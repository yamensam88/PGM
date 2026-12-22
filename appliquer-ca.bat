@echo off
cd /d "%~dp0"
echo CORRECTION DU CA ET DES ADRESSES FACTICES - ecriture en base
echo Un fichier d annulation est depose avant toute ecriture.
echo.
node correction-ca.cjs --appliquer > sortie-ca.txt 2>&1
type sortie-ca.txt
pause
