@echo off
title Shadowing practice
python "%~dp0server.py" %*
if errorlevel 1 pause
