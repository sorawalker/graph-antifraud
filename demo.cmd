@echo off
setlocal
cd /d "%~dp0" || exit /b 1
mkdir dev\local\demo.running 2>nul || (
    echo Check for another demo process or a stale dev\local\demo.running directory. 1>&2
    exit /b 75
)
call :start
set "result=%errorlevel%"
rmdir dev\local\demo.running
exit /b %result%

:start
docker compose -f compose.init.yaml run --rm init || exit /b 1
docker compose up --build --wait --wait-timeout 240 || exit /b 1
docker compose run --rm --build --no-deps demo || exit /b 1
for /f "tokens=*" %%A in ('docker compose port frontend 8080') do echo http://%%A
exit /b 0
