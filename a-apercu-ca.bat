@echo off
cd /d "%~dp0"
echo APERCU - rien ne sera modifie
node correction-ca.cjs > sortie-ca.txt 2>&1
type sortie-ca.txt
pause
