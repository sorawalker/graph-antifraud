import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

const base = `http://127.0.0.1:${Number(process.env.FRONTEND_PORT || 5311)}/api`
const fixture = (name) => readFileSync(`.cache/data/${name}.json`)

function session() {
  let cookie = ''
  return async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
    const form = body instanceof FormData
    const headers = { cookie }
    if (!form) headers['Content-Type'] = 'application/json'
    const response = await fetch(base + path, {
      method,
      headers,
      body: form ? body : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(90000),
    })
    if (!response.ok) throw new Error(`${path} · HTTP ${response.status} · ${await response.text()}`)
    const set = response.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    if (response.status === 204) return
    return path.startsWith('/sample?') ? response.blob() : response.json()
  }
}

async function analyze(api, version, runs) {
  const previous = runs.filter((run) => run.version_id === version.id)
  const done = previous.find((run) => run.status === 'done')
  if (done) return done
  const { id } =
    previous.find((run) => run.status !== 'failed') ??
    (await api('/versions/' + version.id + '/runs', {}))
  for (let i = 0; i < 180; i++) {
    await wait(500)
    const run = await api('/runs/' + id)
    if (run.status === 'failed') throw new Error(run.error)
    if (run.status === 'done') return run
  }
  throw new Error('Время ожидания истекло. Проверьте worker и Kafka.')
}

async function demo() {
  const admin = session()
  const analyst = session()
  const auditor = session()
  try {
    await provision(admin, analyst, auditor)
  } finally {
    await Promise.allSettled([admin, analyst, auditor].map((api) => api('/logout', {})))
  }
}

async function provision(admin, analyst, auditor) {
  const user = await admin('/login', {
    login: 'admin',
    password: process.env.ADMIN_PASSWORD,
  })
  assert.equal(user.role, 'admin')
  const [users, versions, runs, backups] = await Promise.all(
    ['/users', '/versions', '/runs', '/backups'].map((path) => admin(path)),
  )
  const existing = (login) => users.find((account) => account.login === login)
  const file = 'dev/local/demo.env'
  const fresh = users.length === 1 && !versions.length && !backups.length && !runs.length
  const skip = () =>
    console.log('Каталог не соответствует учебному сценарию. Демонстрационные данные не изменены.')
  if (
    !fresh &&
    (!existsSync(file) ||
      users.some(
        ({ login, role }) =>
          login !== 'admin' &&
          !(login === 'analyst' && role === 'analyst') &&
          !(login === 'auditor' && ['analyst', 'auditor'].includes(role)),
      ))
  )
    return skip()
  if (versions.length && (!existing('analyst') || existing('auditor')?.role !== 'auditor')) return skip()

  const raw = fixture('raw')
  const sampleBytes = async (query) => Buffer.from(await (await admin('/sample?' + query)).arrayBuffer())
  const specifications = [
    ['Переводы физлиц.json', raw, 'p2p', 'Розничный бизнес', 'original'],
    ['Переводы физлиц.json', fixture('clean'), 'p2p', 'Розничный бизнес', 'derived'],
    ['Контрольная копия.json', raw, 'training', 'Контроль качества', 'backup'],
    [
      'Тестовые операции.csv',
      await sampleBytes('seed=13&groups=5&dirty=true&format=csv'),
      'training',
      'Контроль качества',
      'original',
    ],
    [
      'Платежи компаний.csv',
      await sampleBytes('seed=9&groups=9&format=csv'),
      'business',
      'Корпоративный бизнес',
      'original',
    ],
  ]
  const matched = specifications.map(([name, bytes, category, department, kind]) => {
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    return versions.find(
      (v) =>
        v.name === name &&
        v.sha256 === sha256 &&
        v.kind === kind &&
        v.category === category &&
        v.department === department &&
        v.owner === 'analyst' &&
        v.revision === (kind === 'derived' ? 2 : 1) &&
        (kind === 'derived' || v.series === v.id) &&
        (kind === 'backup' || !v.archived_at),
    )
  })
  const [original, derived, duplicate, sample, company] = matched
  const allowedRuns = [original, derived, sample, company].filter(Boolean).map((v) => v.id)
  const analyzed = (id) => runs.some((run) => run.version_id === id && run.status === 'done')
  const fullCopy = backups.find((copy) => copy.kind === 'full')
  const incrementalCopy = backups.find((copy) => copy.kind === 'incremental')
  if (
    matched.some((v, index) => Boolean(v) !== index < versions.length) ||
    versions.length > matched.length ||
    (derived && derived.series !== original.series) ||
    (duplicate && duplicate.duplicate_of !== original.id) ||
    (sample && !duplicate.archived_at) ||
    (!company && runs.some((run) => run.version_id !== original?.id)) ||
    runs.some(
      (run) =>
        !allowedRuns.includes(run.version_id) ||
        run.user !== 'analyst' ||
        run.rule_version !== 'v1' ||
        run.params.window_minutes !== 60 ||
        run.params.tolerance_percent !== 5 ||
        run.params.min_clients !== 3,
    ) ||
    backups.length !== Number(Boolean(fullCopy)) + Number(Boolean(incrementalCopy)) ||
    backups.some((copy) => copy.error) ||
    (derived && !fullCopy) ||
    (fullCopy && !analyzed(original?.id)) ||
    (incrementalCopy &&
      (!company || incrementalCopy.parent !== fullCopy?.id || !allowedRuns.every(analyzed)))
  )
    return skip()

  const truth = JSON.parse(fixture('truth'))
  const keys = new Set(truth.map((t) => [t.rule, ...t.ids].join('/')))
  const decisionsFor = (alerts) =>
    ['confirmed', 'rejected'].map((status) => ({
      status,
      hit: alerts.find((a) => keys.has([a.rule, ...a.ids].join('/')) === (status === 'confirmed')),
    }))
  const skipDecisions = () =>
    console.log('Решения по сигналам расходятся с учебным сценарием. Сценарий пропущен.')
  if (!existsSync(file)) {
    const password = () => randomBytes(16).toString('hex')
    writeFileSync(file, `DEMO_ANALYST_PASSWORD=${password()}\nDEMO_AUDITOR_PASSWORD=${password()}\n`, {
      flag: 'wx',
      mode: 0o600,
    })
  }
  const env = Object.fromEntries(
    readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split('=')),
  )
  const accounts = [
    [analyst, { login: 'analyst', password: env.DEMO_ANALYST_PASSWORD }],
    [auditor, { login: 'auditor', password: env.DEMO_AUDITOR_PASSWORD }],
  ]
  assert.ok(
    accounts.every(([, { password }]) => /^[a-f0-9]{32}$/.test(password)),
    `Проверьте пароли учебных пользователей в ${file}.`,
  )
  for (const [api, credentials] of accounts) {
    const account = existing(credentials.login)
    if (account) assert.equal((await api('/login', credentials)).id, account.id)
  }
  const currentAlerts = runs.length ? await admin('/alerts') : []
  const reviewed = currentAlerts.filter((alert) => alert.status !== 'new')
  const audit = reviewed.length || incrementalCopy ? await admin('/audit') : []
  const previousResult = runs.find((run) => run.version_id === derived?.id && run.status === 'done')
  const previousDecisions = previousResult
    ? decisionsFor(currentAlerts.filter((alert) => alert.run_id === previousResult.id))
    : []
  const [confirmation, rejection] = previousDecisions
  if (
    previousDecisions.some(({ hit }) => !hit) ||
    reviewed.some(
      (alert) =>
        !previousDecisions.some(
          ({ hit, status }) => hit.id === alert.id && [status, 'review'].includes(alert.status),
        ) ||
        audit.some(
          (entry) =>
            entry.action === 'alert.decision' &&
            entry.detail.startsWith(alert.id + ' · ') &&
            entry.user !== 'analyst',
        ),
    ) ||
    (rejection && rejection.hit.status !== 'new' && confirmation.hit.status !== 'confirmed')
  )
    return skipDecisions()
  if (incrementalCopy) {
    if (previousDecisions.some(({ hit, status }) => hit.status !== status)) return skipDecisions()
    const data = await auditor('/dashboard')
    if (data.confirmed !== 1 || data.alerts !== currentAlerts.length) return skipDecisions()
    const transfers = versions.reduce((sum, version) => sum + version.quality.valid, 0)
    const detail = `${incrementalCopy.id} · ${versions.length} версий · ${transfers} переводов · ${data.alerts} сигналов`
    if (audit.some((entry) => entry.action === 'backup.verify' && entry.detail === detail)) {
      console.log(`Демонстрационный сценарий уже выполнен. Учётные записи находятся в ${file}.`)
      return
    }
  }
  for (const [api, credentials] of accounts) {
    if (!existing(credentials.login)) await api('/register', credentials)
  }
  const viewer = await auditor('/me')
  if (viewer.role === 'analyst') await admin('/users/' + viewer.id, { role: 'auditor' }, 'PATCH')
  assert.equal((await auditor('/me')).role, 'auditor')
  async function upload(index, parent_id = '') {
    if (matched[index]) return matched[index]
    const [name, bytes, category, department, kind] = specifications[index]
    const form = new FormData()
    for (const [k, v] of Object.entries({
      name,
      category,
      department,
      kind,
      parent_id,
    }))
      form.set(k, v)
    form.set('file', new Blob([bytes]), name)
    return analyst('/versions', form)
  }

  const first = await upload(0)
  const baseline = await analyze(analyst, first, runs)
  const full = fullCopy ?? (await admin('/backups', { kind: 'full' }))
  const clean = await upload(1, first.id)
  assert.equal(clean.revision, 2)
  assert.ok(first.quality.invalid > 0 && clean.quality.valid === clean.quality.total)
  const copy = await upload(2)
  assert.equal(copy.duplicate_of, first.id)
  if (!copy.archived_at) await admin('/versions/' + copy.id + '/archive', { archived: true })
  const lab = await upload(3)
  const business = await upload(4)
  await analyze(analyst, lab, runs)
  await analyze(analyst, business, runs)
  const result = await analyze(analyst, clean, runs)
  const alerts = await analyst('/alerts?run_id=' + result.id)
  assert.equal(result.alert_count, alerts.length)
  for (const { hit, status } of decisionsFor(alerts)) {
    assert.ok(hit)
    if (hit.status === status) continue
    const path = '/alerts/' + hit.id
    if (hit.status === 'new') await analyst(path, { status: 'review' }, 'PATCH')
    await analyst(path, { status }, 'PATCH')
  }
  if ((await auditor('/dashboard')).confirmed !== 1) return skipDecisions()
  const backup = incrementalCopy ?? (await admin('/backups', { kind: 'incremental' }))
  assert.equal(backup.parent, full.id)
  const restored = await admin('/backups/' + backup.id + '/restore', {})
  const data = await auditor('/dashboard')
  if (data.confirmed !== 1) return skipDecisions()
  assert.equal(restored.versions, 5)
  assert.equal(restored.alerts, data.alerts)
  assert.equal(restored.nodes, data.nodes)
  assert.equal(restored.edges, data.edges)
  console.log(
    `Готово. Учётные записи analyst и auditor находятся в ${file}. Сигналы по версиям 1 и 2 — ${baseline.alert_count} и ${result.alert_count}.`,
  )
  console.log('Проверка восстановления', restored)
}

demo().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
