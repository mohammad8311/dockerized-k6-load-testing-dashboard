docker-compose up -d influxdb grafana
echo "--------------------------------------------------------------------------------------"
echo "Load testing with Grafana dashboard http://localhost:3000/d/gk6"
echo "--------------------------------------------------------------------------------------"
docker-compose run --rm k6 run Test.js
