@echo off
cd /d "%~dp0"
echo APERCU - rien ne sera modifie
node correction-tournees.cjs > sortie-tournees.txt 2>&1
type sortie-tournees.txt
pause
