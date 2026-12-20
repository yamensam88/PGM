@echo off
cd /d "%~dp0"
echo MISE A JOUR DE LA BASE - les modifications sont definitives
echo.
echo 1/2 - ajout de la colonne salaire brut
npx prisma db push
if errorlevel 1 goto fin
echo.
echo 2/2 - coherence des statuts et nettoyage
node maj-base.cjs --appliquer
:fin
pause
