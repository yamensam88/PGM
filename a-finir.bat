@echo off
cd /d "%~dp0"
echo ENQUETE ET FUSION DES DOUBLONS
echo Un fichier d annulation est depose avant toute ecriture.
echo.
node finir.cjs > sortie-finir.txt 2>&1
type sortie-finir.txt
pause
