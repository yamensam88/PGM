@echo off
cd /d "%~dp0"
echo ETAPE 1 sur 2 - ajout de la colonne salaire brut en base
echo Aucune donnee existante n'est modifiee.
echo.
node ajout-colonne-brut.cjs
pause
