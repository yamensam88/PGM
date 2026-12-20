@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo    DIAGNOSTIC DES CHIFFRES PGM
echo    Lecture seule - aucune modification
echo ============================================
echo.
node diagnostic-chiffres.cjs
echo.
echo ============================================
echo    Termine. Le rapport est dans
echo    diagnostic-resultat.txt
echo ============================================
echo.
pause
