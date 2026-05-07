#!/bin/bash

# Configuration
APP_DIR="/Users/ajiunhang1004/Documents/Code/trading-bot-panel"
PORT=3000

# Functions
function start_app {
    echo "Starting Trading Bot Panel..."
    if lsof -i :$PORT > /dev/null; then
        echo "App is already running on port $PORT."
        exit 1
    fi
    
    cd "$APP_DIR" || { echo "Directory not found: $APP_DIR"; exit 1; }
    
    # Check if node_modules exists, install dependencies if not
    if [ ! -d "node_modules" ]; then
        echo "Dependencies not found. Installing..."
        npm install --legacy-peer-deps
        if [ $? -ne 0 ]; then
            echo "Failed to install dependencies. Please check your npm setup."
            exit 1
        fi
        echo "Dependencies installed successfully!"
    fi
    
    # Start npm run dev in the background and log output
    nohup npm run dev -- --port $PORT > app.log 2>&1 &
    
    # Wait a moment to ensure it starts
    sleep 3
    
    if lsof -i :$PORT > /dev/null; then
        echo "Application started successfully!"
        echo "Access it at: http://localhost:$PORT"
        echo "Logs: $APP_DIR/app.log"
    else
        echo "Failed to start. Check logs at $APP_DIR/app.log"
    fi
}

function stop_app {
    echo "Stopping Trading Bot Panel..."
    # Find PID using lsof (list open files) for the specific port
    PID=$(lsof -t -i :$PORT)
    
    if [ -z "$PID" ]; then
        echo "No application found running on port $PORT."
    else
        echo "$PID" | xargs kill
        echo "Application (PIDs: $PID) stopped."
    fi
}

function status_app {
    PID=$(lsof -t -i :$PORT)
    if [ -z "$PID" ]; then
        echo "Trading Bot Panel is NOT running."
    else
        echo "Trading Bot Panel IS running (PID $PID) on port $PORT."
    fi
}

# Command handling
case "$1" in
    start)
        start_app
        ;;
    stop)
        stop_app
        ;;
    restart)
        stop_app
        sleep 1
        start_app
        ;;
    status)
        status_app
        ;;
    *)
        echo "Usage: $0 {start|stop|restart|status}"
        exit 1
esac
