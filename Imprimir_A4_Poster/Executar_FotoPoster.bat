@echo off
title FotoPoster A4 - Impressio en Multiples Fulls A4
cd /d "%~dp0"

echo ===================================================
echo     Iniciant FotoPoster A4...
echo ===================================================
echo.

python app.py

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo S'ha produit un error en executar l'aplicacio.
    echo Assegura't de tenir instal·lat Python i les dependencies:
    echo     pip install -r requirements.txt
    echo.
    pause
)
