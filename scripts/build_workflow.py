"""Builds workflow/weekly-sales-report.json from the Code-node sources in workflow/code/.

Keeping the JavaScript in separate files makes it reviewable in Git; this script
embeds it into an importable n8n workflow.
"""
import json
import pathlib
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[1]
CODE = ROOT / "workflow" / "code"


def nid():
    return str(uuid.uuid4())


def node(name, type_, version, pos, params, **extra):
    n = {"parameters": params, "id": nid(), "name": name, "type": type_,
         "typeVersion": version, "position": pos}
    n.update(extra)
    return n


nodes = [
    node("Run manually", "n8n-nodes-base.manualTrigger", 1, [0, 0], {}),
    node("Every Monday 7:00", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 200],
         {"rule": {"interval": [{"field": "weeks", "weeksInterval": 1,
                                 "triggerAtDay": [1], "triggerAtHour": 7}]}}),
    node("Read orders CSV", "n8n-nodes-base.readWriteFile", 1, [240, 100],
         {"fileSelector": "/data/orders.csv", "options": {}}),
    node("Parse orders", "n8n-nodes-base.extractFromFile", 1, [460, 100],
         {"operation": "csv", "options": {}}),
    node("Read inventory CSV", "n8n-nodes-base.readWriteFile", 1, [680, 100],
         {"fileSelector": "/data/inventory.csv", "options": {}}, executeOnce=True),
    node("Parse inventory", "n8n-nodes-base.extractFromFile", 1, [900, 100],
         {"operation": "csv", "options": {}}),
    node("Calculate weekly KPIs", "n8n-nodes-base.code", 2, [1120, 100],
         {"jsCode": (CODE / "calculate_kpis.js").read_text()}),
    node("Write insights & build email", "n8n-nodes-base.code", 2, [1340, 100],
         {"jsCode": (CODE / "build_report.js").read_text()}),
    node("Needs attention?", "n8n-nodes-base.if", 2.2, [1580, -80],
         {"conditions": {"options": {"caseSensitive": True, "leftValue": "", "typeValidation": "strict"},
                         "conditions": [{"id": nid(), "leftValue": "={{ $json.needs_attention }}",
                                         "rightValue": "",
                                         "operator": {"type": "boolean", "operation": "true", "singleValue": True}}],
                         "combinator": "and"},
          "options": {}}),
    node("Slack alert", "n8n-nodes-base.slack", 2.3, [1820, -100],
         {"select": "channel", "channelId": {"__rl": True, "value": "#sales", "mode": "name"},
          "text": "={{ $json.slack_text }}", "otherOptions": {}},
         disabled=True),
    node("Email report to managers", "n8n-nodes-base.emailSend", 2.1, [1580, 100],
         {"fromEmail": "reports@example.com", "toEmail": "sales-managers@example.com",
          "subject": "={{ $json.subject }}", "emailFormat": "html", "html": "={{ $json.html }}",
          "options": {}},
         disabled=True),
    node("Convert to HTML file", "n8n-nodes-base.convertToFile", 1.1, [1580, 280],
         {"operation": "toText", "sourceProperty": "html",
          "options": {"fileName": "=weekly-report-{{ $json.week_start }}.html"}}),
    node("Save report to /output", "n8n-nodes-base.readWriteFile", 1, [1820, 280],
         {"operation": "write", "fileName": "=/output/weekly-report-{{ $('Write insights & build email').item.json.week_start }}.html",
          "options": {}}),
    node("Note", "n8n-nodes-base.stickyNote", 1, [-40, -300],
         {"content": "## Weekly Sales Report automation\nEvery Monday: reads orders + inventory, calculates KPIs vs last week and the 4-week average, writes plain-English insights, flags problems, and sends an HTML report.\n\n**Demo setup:** data is synthetic; email and Slack nodes are disabled until you add SMTP / Slack credentials. The report is also saved to `/output`.",
          "height": 190, "width": 560, "color": 7}),
]

c = lambda target: {"node": target, "type": "main", "index": 0}
connections = {
    "Run manually": {"main": [[c("Read orders CSV")]]},
    "Every Monday 7:00": {"main": [[c("Read orders CSV")]]},
    "Read orders CSV": {"main": [[c("Parse orders")]]},
    "Parse orders": {"main": [[c("Read inventory CSV")]]},
    "Read inventory CSV": {"main": [[c("Parse inventory")]]},
    "Parse inventory": {"main": [[c("Calculate weekly KPIs")]]},
    "Calculate weekly KPIs": {"main": [[c("Write insights & build email")]]},
    "Write insights & build email": {"main": [[c("Needs attention?"), c("Email report to managers"), c("Convert to HTML file")]]},
    "Needs attention?": {"main": [[c("Slack alert")], []]},
    "Convert to HTML file": {"main": [[c("Save report to /output")]]},
}

wf = {
    "id": "WeeklySalesRpt01",
    "name": "Weekly Sales Report (KPIs, insights & alerts)",
    "nodes": nodes,
    "connections": connections,
    "settings": {"executionOrder": "v1", "timezone": "America/Sao_Paulo"},
    "pinData": {},
    "active": False,
}

out = ROOT / "workflow" / "weekly-sales-report.json"
out.write_text(json.dumps(wf, indent=2, ensure_ascii=False))
print("wrote", out)
