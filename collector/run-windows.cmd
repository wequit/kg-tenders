@echo off
rem Запуск сборщика на ПК с Windows. Впишите адрес сайта и токен ниже.
rem Для автозапуска добавьте этот файл в «Планировщик заданий» (каждые 3 часа).
set SITE_URL=https://ВАШ-САЙТ.vercel.app
set INGEST_TOKEN=ВАШ_ТОКЕН
cd /d "%~dp0"
node collect.mjs >> collect.log 2>&1
