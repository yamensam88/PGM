@echo off
cd /d "%~dp0"
echo MISE A JOUR DE LA BASE - les modifications sont definitives
echo.
echo Coherence des statuts, TVA et index. AUCUNE suppression d'espace.
node maj-base.cjs --appliquer
pause
