from fastapi.testclient import TestClient

from phishingan.api import app


def test_health_and_samples():
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        samples = client.get("/api/samples")
        assert samples.status_code == 200
        assert len(samples.json()["samples"]) >= 4


def test_scan_endpoint_returns_structured_result():
    with TestClient(app) as client:
        response = client.post(
            "/api/scan",
            json={"text": "Dear Customer, verify your password immediately at http://192.0.2.44/login"},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["verdict"] in {"phishing", "suspicious", "legitimate"}
        assert "reasons" in body
        assert "urls" in body
        assert body["urls"][0]["defanged"].startswith("hxxp://")


def test_scan_rejects_short_input():
    with TestClient(app) as client:
        response = client.post("/api/scan", json={"text": "short"})
        assert response.status_code == 422


def test_index_is_served():
    with TestClient(app) as client:
        response = client.get("/")
        assert response.status_code == 200
        assert "PhishinGAN" in response.text


def test_alerts_and_metrics_endpoints():
    with TestClient(app) as client:
        metrics = client.get("/api/metrics")
        assert metrics.status_code == 200
        assert "alert_summary" in metrics.json()

        created = client.post(
            "/api/alerts",
            json={
                "title": "Test phishing alert",
                "sender": "bad@example.tk",
                "url": "hxxps://example[.]tk/login",
                "verdict": "phishing",
                "risk_score": 91,
                "source": "extension",
            },
        )
        assert created.status_code == 200
        alert_id = created.json()["alert"]["id"]

        listed = client.get("/api/alerts")
        assert listed.status_code == 200
        assert any(a["id"] == alert_id for a in listed.json()["alerts"])

        updated = client.patch(f"/api/alerts/{alert_id}", json={"status": "resolved"})
        assert updated.status_code == 200
        assert updated.json()["alert"]["status"] == "resolved"
