@echo off
chcp 65001 > nul
echo ============================================================
echo Запуск стека мониторинга Heew CRM (Prometheus + Grafana + Loki)
echo ============================================================
echo.

where docker >nul 2>nul
if %errorlevel% neq 0 (
    echo [ОШИБКА] Docker не обнаружен в системе.
    echo Пожалуйста, установите или запустите Docker Desktop: https://www.docker.com/products/docker-desktop/
    echo.
    echo После установки Docker Desktop повторите запуск этого файла.
    pause
    exit /b 1
)

echo Запуск контейнеров через Docker Compose...
docker compose -f "%~dp0docker-compose.monitoring.yml" up -d

if %errorlevel% equ 0 (
    echo.
    echo [УСПЕХ] Стек мониторинга успешно запущен!
    echo.
    echo Grafana UI:  http://localhost:3001 (пароль задается переменной GRAFANA_ADMIN_PASSWORD)
    echo Prometheus:  http://localhost:9090
    echo Loki:        http://localhost:3100
    echo.
    echo Дашборды загружены автоматически в папку "Heew CRM".
) else (
    echo.
    echo [ОШИБКА] Не удалось запустить контейнеры. Убедитесь, что Docker Desktop запущен.
)

pause
