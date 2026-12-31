"""Exercise the assistant's read-only roster window without a database or model."""
from datetime import datetime
from unittest.mock import Mock

import pytest

import server


@pytest.mark.parametrize("day", ["2027-01-01", "2027-05-01", "2028-03-01", "2027-01-15"])
def test_overnight_context(monkeypatch, day):
    now = datetime.fromisoformat(day + "T07:29:00+05:30")
    yesterday = now - server.timedelta(days=1)
    previous = yesterday.strftime("%Y-%m")
    current = now.strftime("%Y-%m")
    docs = {previous: dict(_id=previous, engineers=[
        dict(name="Example", shifts={str(yesterday.day): "NS"})
    ])}
    if current != previous:
        docs[current] = dict(_id=current, status="draft", engineers=[
            dict(name="Example", shifts={"1": "OFF", "2": "SG"})
        ])
    collection = Mock()
    collection.find_one.side_effect = lambda query: docs.get(query["_id"])
    monkeypatch.setattr(server, "ATLAS_DB", {"rosters": collection})
    monkeypatch.setattr(server, "get_ist_now", lambda: now)
    context = server.build_roster_grounding_context()
    assert context["today_shifts"] == context["tomorrow_shifts"] == {}
    assert [d["month_id"] for d in context["raw_roster_docs"]] == [previous]
    assert [e["shift"] for e in context["on_duty_engineers"]] == ["NS"]
    now = now.replace(minute=30)
    assert not server.build_roster_grounding_context()["on_duty_engineers"]
    if current != previous:
        manager = server.build_roster_grounding_context({"role": "manager"})
        assert manager["tomorrow_shifts"] == {"Example": "SG"}
        del docs[current]
        assert not server.build_roster_grounding_context()["today_shifts"]
