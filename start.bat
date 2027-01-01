@echo off
title Manabou
python "%~dp0server.py" %*
if errorlevel 1 pause
