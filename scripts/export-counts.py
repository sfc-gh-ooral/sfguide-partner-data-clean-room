"""Adds exportCounts to lib/sample/data.json: the audience size ROOM.EXPORT_SEGMENT would compute for
every segment and region, so Sample mode blocks or exports exactly like Live. Runs as PDCR_ADMIN_ROLE
(the procedure owner). Uses the Snowflake connection named in SNOWFLAKE_CONNECTION_NAME (key-pair auth)."""
import json, os
import snowflake.connector

c = snowflake.connector.connect(connection_name=os.environ.get('SNOWFLAKE_CONNECTION_NAME', 'default'),
                                role='PDCR_ADMIN_ROLE', warehouse='PDCR_WH', database='PARTNER_CLEAN_ROOM_DEMO')
rows = c.cursor().execute("""
  SELECT ch.segment, COALESCE(ch.region, '') AS region, COUNT(*)
  FROM PARTNER.PARTNER_CUSTOMERS pc JOIN BANK.CARDHOLDERS ch ON ch.match_key = pc.match_key
  GROUP BY GROUPING SETS ((ch.segment, ch.region), (ch.segment)) ORDER BY 1, 2""").fetchall()
p = 'lib/sample/data.json'
d = json.load(open(p))
d['exportCounts'] = {f'{s}|{r}': n for s, r, n in rows}
json.dump(d, open(p, 'w'), indent=1)
open(p, 'a').write('\n')
print(len(rows), 'export counts written')
