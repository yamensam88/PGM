@echo off
cd /d "%~dp0"
echo CORRECTION DES TOURNEES - les modifications sont ecrites en base
echo Un fichier d'annulation est depose avant toute ecriture.
echo.
node correction-tournees.cjs --appliquer > sortie-tournees.txt 2>&1
type sortie-tournees.txt
pause
