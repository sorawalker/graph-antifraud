"""Замер очереди и полной длительности задания на локальном стеке.

Из корня репозитория выполните:

    make init
    export API_PORT=16310 POSTGRES_PORT=16434 NEO4J_PORT=19687 NEO4J_HTTP_PORT=19474
    export KAFKA_PORT=39662 DEV_SUBNET=10.224.207.0/28
    docker compose -p graph-antifraud-latency up --build --wait --wait-timeout 180 api worker
    python3 dev/measure.py .cache/data
    docker compose -p graph-antifraud-latency down -v

Последняя команда удаляет тома экспериментального проекта. Выполните её
и при ошибке замера перед повторным запуском.
"""

import argparse
import csv
import json
import sys
from datetime import datetime
from pathlib import Path
from statistics import median
from tempfile import NamedTemporaryFile
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
from uuid import UUID, uuid4


API = "http://127.0.0.1:16310/api"
DATASETS = ("raw.json", "clean.json")
TIMESTAMPS = ("created_at", "started_at", "finished_at")
METRICS = ("queue_ms", "total_ms")
FIELDS = ("dataset", "phase", "sequence", "repeat", "version_id", "run_id",
          "status", "alert_count", *TIMESTAMPS, *METRICS)
REPEATS = 7


class APIClient:
    def __init__(self):
        self.opener = build_opener(ProxyHandler({}), HTTPCookieProcessor())

    def request(self, path, expected, body=None, content_type="application/json"):
        request = Request(API + path, data=body, headers={"Content-Type": content_type})
        try:
            with self.opener.open(request, timeout=30) as response:
                if response.status != expected:
                    raise ValueError(f"{path}: ожидался HTTP {expected}, получен {response.status}")
                result = json.load(response)
        except HTTPError as error:
            raise ValueError(f"{path}: HTTP {error.code}, ожидался {expected}") from None
        except (URLError, TimeoutError):
            raise ValueError(f"{path}: API недоступен или не ответил вовремя") from None
        if not isinstance(result, dict):
            raise ValueError(f"{path}: ожидался объект JSON")
        return result

    def upload(self, path):
        boundary = uuid4().hex
        header = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{path.name}"\r\n'
            "Content-Type: application/json\r\n\r\n"
        )
        body = header.encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
        return response_id(self.request("/versions", 201, body, f"multipart/form-data; boundary={boundary}"))


def response_id(response):
    value = response.get("id")
    if not isinstance(value, str) or str(UUID(value)) != value:
        raise ValueError("API вернул неверный идентификатор")
    return value


def durations(run):
    timestamps = []
    for key in TIMESTAMPS:
        value = run.get(key)
        if not isinstance(value, str):
            raise ValueError(f"API не вернул метку времени {key}")
        # PostgreSQL убирает конечные нули, а %f читает от 1 до 6 цифр.
        fraction = ".%f" if "." in value else ""
        timestamps.append(datetime.strptime(value, f"%Y-%m-%dT%H:%M:%S{fraction}%z"))
    created, started, finished = timestamps
    if not created <= started <= finished:
        raise ValueError("Нарушен порядок меток времени задания")
    return (started - created).total_seconds() * 1000, (finished - created).total_seconds() * 1000


def measure_run(api, version_id):
    queued = api.request(f"/versions/{version_id}/runs", 202, b"{}")
    run_id = response_id(queued)
    if queued.get("status") != "queued":
        raise ValueError(f"Задание {run_id} не получило статус queued")
    deadline = monotonic() + 180
    while monotonic() < deadline:
        run = api.request(f"/runs/{run_id}", 200)
        if run.get("id") != run_id or run.get("version_id") != version_id:
            raise ValueError(f"Ответ API не соответствует заданию {run_id}")
        status = run.get("status")
        if status == "done":
            alerts = run.get("alert_count")
            if type(alerts) is not int or alerts < 0:
                raise ValueError(f"Неверное число сигналов задания {run_id}")
            return {
                "version_id": version_id, "run_id": run_id, "status": status, "alert_count": alerts,
                **{key: run[key] for key in TIMESTAMPS},
                **dict(zip(METRICS, durations(run))),
            }
        if status not in ("queued", "running"):
            raise ValueError(f"Задание {run_id} завершилось ошибкой или сменило статус некорректно")
        sleep(0.1)
    raise ValueError(f"Задание {run_id} не завершилось за 180 секунд")


def write_results(path, rows):
    with NamedTemporaryFile(mode="w", encoding="utf-8", newline="", dir=path.parent, delete=False) as handle:
        temporary = Path(handle.name)
        try:
            writer = csv.DictWriter(handle, FIELDS)
            writer.writeheader()
            for row in rows:
                writer.writerow({**row, **{key: f"{row[key]:.3f}" for key in METRICS}})
            handle.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def measure(directory):
    admin_file = Path(__file__).resolve().parent / "local" / "admin.env"
    if not admin_file.is_file():
        raise ValueError("Сначала выполните make init")
    key, _, password = admin_file.read_text(encoding="utf-8").strip().partition("=")
    if key != "ADMIN_PASSWORD" or not password:
        raise ValueError("Проверьте локальный dev/local/admin.env")
    api = APIClient()
    api.request("/login", 200, json.dumps({"login": "admin", "password": password}).encode())
    versions = {name: api.upload(directory / name) for name in DATASETS}
    if len(set(versions.values())) != len(versions):
        raise ValueError("Импорт вернул одинаковые идентификаторы версий")
    rows = []
    run_ids = set()
    for repeat in range(REPEATS + 1):
        for dataset, version_id in versions.items():
            row = measure_run(api, version_id)
            if row["run_id"] in run_ids:
                raise ValueError("API повторно вернул идентификатор задания")
            run_ids.add(row["run_id"])
            rows.append(dict(row, dataset=dataset, phase="repeat" if repeat else "warmup",
                             sequence=len(rows) + 1, repeat=repeat))

    summaries = []
    for dataset, version_id in versions.items():
        sample = [row for row in rows if row["dataset"] == dataset and row["phase"] == "repeat"]
        metrics = {key: median(row[key] for row in sample) for key in METRICS}
        summaries.append(dict(metrics, dataset=dataset, phase="median", version_id=version_id))
    write_results(directory / "queue.csv", rows + summaries)
    for row in summaries:
        print(f'{row["dataset"]}: queue_ms={row["queue_ms"]:.3f}, total_ms={row["total_ms"]:.3f}')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("directory", type=Path, help="каталог с raw.json и clean.json для записи queue.csv")
    args = parser.parse_args()
    try:
        measure(args.directory)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Замер прерван: {error}\n")


if __name__ == "__main__":
    main()
