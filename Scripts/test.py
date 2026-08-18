import pandas as pd

# Read the CSV file
df = pd.read_csv('id_vo.csv')

# Or print each ID one by one
for id_value in df['sourceid']:
    print(id_value)

    import requests

    url = "http://172.16.0.151/api/v1/bsalesreturns/regenerate_sales_return_voucher?id="+ str(id_value)

    payload = {}
    headers = {
        'Authorization': 'Bearer eyJhbGciOiJIUzM4NCJ9.eyJzdWIiOiJRQTEiLCJpYXQiOjE3NjgyMTk1NTAsImV4cCI6MTc2ODMwNTk1MCwidXNlcklkIjo1NTIsInVzZXJJcEFkZHJlc3MiOiIxMC4yMDAuMTE3LjE5NyIsImF1dGhvcml0aWVzIjpbIlVTRVIiLCJBRE1JTiJdfQ.SFEQ1AecVDj7-XFwOUPxPgJ7gPil_NaFGTT744O3HifDe81AEufwSaLlkIJ7DW'
    }

    response = requests.request("PUT", url, headers=headers, data=payload)

    print(response)
    
