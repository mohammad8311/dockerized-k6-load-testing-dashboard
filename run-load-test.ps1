docker-compose up -d influxdb grafana
Write-Output "--------------------------------------------------------------------------------------"
Write-Output "Load testing with Grafana dashboard http://localhost:3000/d/gk6"
Write-Output "--------------------------------------------------------------------------------------"
docker-compose run --rm k6 run Test.js
