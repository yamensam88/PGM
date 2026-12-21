@echo off
REM Raccourci de lancement : appelle deployer.bat sans le modifier.
REM Son nom commence par "a-" pour rester visible en haut de la liste.
cd /d "%~dp0"
call deployer.bat
