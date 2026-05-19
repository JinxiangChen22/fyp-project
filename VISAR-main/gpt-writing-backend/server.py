import re
import os
import json
import uuid
import openai
from datetime import datetime
try:
    from openai import OpenAI
except ImportError:
    OpenAI = None
from flask import Flask, redirect, render_template, request, url_for, make_response, jsonify
from flask_cors import CORS, cross_origin

# ── DNS override for MongoDB Atlas SRV resolution ────────────────────────────
# On Windows, dnspython sometimes pulls a malformed nameserver list from the
# system (e.g. '; ;') which makes mongodb+srv:// connections fail with
# "nameserver ; is not a dns.nameserver.Nameserver instance".
# Force public resolvers so SRV lookups always succeed.
import dns.resolver
dns.resolver.default_resolver = dns.resolver.Resolver(configure=False)
dns.resolver.default_resolver.nameservers = ['8.8.8.8', '1.1.1.1']

from pymongo import MongoClient

# Force dnspython to use public DNS servers for SRV record resolution.
# Windows can return malformed nameserver entries (e.g. ";") which break the
# default resolver when connecting to mongodb+srv:// URIs.
try:
    import dns.resolver
    dns.resolver.default_resolver = dns.resolver.Resolver(configure=False)
    dns.resolver.default_resolver.nameservers = ["8.8.8.8", "1.1.1.1"]
except Exception as _dns_err:
    print("Warning: failed to configure dnspython resolver:", _dns_err)

app = Flask(__name__)
cors = CORS(app)
app.config['CORS_HEADERS'] = 'Content-Type'
model_type = None
tempature = 0.6
max_tokens = 2048
enablePreload = False
test = False

def _load_json(path: str):
    with open(path, encoding="utf-8-sig") as f:
        return json.load(f)


def _extract_json_from_response(raw_text):
    """Attempt to parse JSON from an LLM response, tolerating fenced code blocks."""
    try:
        return json.loads(raw_text)
    except Exception:
        pass
    fenced = re.search(r"```(?:json)?\s*(.*?)\s*```", raw_text, re.S)
    if fenced:
        snippet = fenced.group(1)
        try:
            return json.loads(snippet)
        except Exception:
            pass
    trimmed = raw_text.strip()
    if trimmed.startswith("[") and trimmed.endswith("]"):
        try:
            return json.loads(trimmed)
        except Exception:
            pass
    raise ValueError("Unable to parse JSON from model response")


def _split_sentences_with_offsets(text, max_sentences=25):
    """Split text into sentence spans (start, end)."""
    spans = []
    pattern = re.compile(r"[^.!?。！？\n]+[.!?。！？\n]*")
    for match in pattern.finditer(text):
        raw = match.group(0)
        trimmed = raw.strip()
        if not trimmed:
            continue
        leading = raw.index(trimmed[0])
        start = match.start() + leading
        end = start + len(trimmed)
        spans.append((start, end))
    if not spans and text.strip():
        spans.append((0, len(text.strip())))
    # group into chunks by max_sentences
    chunks = []
    for i in range(0, len(spans), max_sentences):
        batch = spans[i : i + max_sentences]
        chunk_start = batch[0][0]
        chunk_end = batch[-1][1]
        chunks.append((chunk_start, chunk_end, batch))
    return spans, chunks


def _fallback_segments(text, allowed_labels):
    """Local fallback: split into sentences and assign labels heuristically."""
    spans, _ = _split_sentences_with_offsets(text, max_sentences=999)
    if not spans:
        return []
    priority = ["main", "support", "discussion", "key", "counter"]
    labels = [label for label in priority if label in allowed_labels]
    if not labels:
        labels = allowed_labels
    segments = []
    for idx, (start, end) in enumerate(spans):
        label = labels[min(idx, len(labels) - 1)]
        snippet = text[start:end].strip()
        segments.append(
            _ensure_segment_positions(
                {
                    "id": f"seg-fallback-{idx}",
                    "label": label,
                    "text": snippet,
                    "reason": "Fallback heuristic segmentation",
                    "start": start,
                    "end": end,
                },
                text,
            )
        )
    return segments


def _ensure_segment_positions(segment, original_text):
    snippet = (segment.get("text") or "").strip()
    start = segment.get("start")
    end = segment.get("end")
    
    # Always attempt to find exact position to ensure alignment
    if snippet:
        idx = original_text.find(snippet)
        if idx != -1:
            start = idx
            end = idx + len(snippet)
            
    if start is None:
        start = 0
    if end is None:
        end = start + len(snippet)
    segment["start"] = int(start)
    segment["end"] = int(end)
    if not segment.get("id"):
        segment["id"] = f"seg-{uuid.uuid4().hex[:8]}"
    if segment.get("label"):
        segment["label"] = str(segment["label"]).strip()
    segment.setdefault("metadata", {})
    return segment


def _normalize_segment_labels(payload_segments, allowed_labels, max_key_points=3, text=None):
    allowed_lower = {label.lower(): label for label in allowed_labels}
    mapped_aliases = {
        "thesis": "main",
        "claim": "main",
        "idea": "key",
        "keyword": "key",
        "example": "support",
        "evidence": "support",
        "counterargument": "counter",
        "rebuttal": "counter",
        "refute": "counter_evidence",
        "refutation": "counter_evidence",
        "counterevidence": "counter_evidence",
        "counter-evidence": "counter_evidence",
        "summary": "conclusion",
        "closing": "conclusion",
    }
    normalized = []
    paragraph_key_counts = {}

    def paragraph_index(start):
        if text is None or start is None or start < 0:
            return 0
        return text.count("\n\n", 0, int(start))

    for segment in payload_segments:
        label = str(segment.get("label") or "").strip().lower()
        label = mapped_aliases.get(label, label)
        para_idx = paragraph_index(segment.get("start"))
        if label == "key":
            count = paragraph_key_counts.get(para_idx, 0) + 1
            paragraph_key_counts[para_idx] = count
            if count > max_key_points:
                label = "support"
        if label not in allowed_lower:
            label = "discussion"
        segment["label"] = label
        normalized.append(segment)
    return normalized


def _create_dep_node(node_id, node_type, prompt, parent_key=None, label=None, metadata=None):
    node = {
        "prompt": prompt.strip(),
        "type": node_type,
        "children": [],
        "parent": parent_key,
        "isImplemented": False,
        "needsUpdate": True,
        "text": "",
    }
    if label:
        node.setdefault("metadata", {})
        node["metadata"]["label"] = label
    if metadata:
        node.setdefault("metadata", {})
        node["metadata"].update(metadata)
    return node


ENTITY_RELATIONSHIP_TYPES = {"featuredBy", "elaboratedBy", "supportedBy", "attackedBy"}


def _paragraph_index(text, start):
    if text is None or start is None or start < 0:
        return 0
    return text.count("\n\n", 0, int(start))


LABEL_GROUPS = {
    "main": {"main", "thesis", "claim"},
    "key": {"key", "keyword", "idea"},
    "support": {"support", "evidence", "example"},
    "discussion": {"discussion", "analysis", "elaboration"},
    "counter": {"counter", "counterargument", "rebuttal"},
    "counter_evidence": {"counter_evidence", "counterevidence", "counter-evidence", "refute", "refutation"},
    "conclusion": {"conclusion", "summary", "closing"},
}

LABEL_TO_NODE_TYPE = {
    "main": "featuredBy",
    "key": "featuredBy",
    "support": "supportedBy",
    "discussion": "elaboratedBy",
    "counter": "attackedBy",
    "counter_evidence": "attackedBy",
    "conclusion": "featuredBy",
}


def _canonical_label(label):
    normalized = str(label or "").strip().lower()
    for canonical, aliases in LABEL_GROUPS.items():
        if normalized in aliases:
            return canonical
    return "discussion"


def _select_parent_for_label(canonical_label, anchors, root_key):
    if canonical_label == "main":
        return root_key
    if canonical_label == "key":
        return anchors.get("main") or root_key
    if canonical_label == "support":
        return anchors.get("key") or anchors.get("main") or root_key
    if canonical_label == "discussion":
        return (
            anchors.get("support")
            or anchors.get("key")
            or anchors.get("main")
            or root_key
        )
    if canonical_label == "counter":
        return (
            anchors.get("discussion")
            or anchors.get("support")
            or anchors.get("key")
            or anchors.get("main")
            or root_key
        )
    return anchors.get("key") or anchors.get("main") or root_key


def _update_label_context(canonical_label, node_id, anchors):
    if canonical_label == "main":
        anchors["main"] = node_id
        anchors["key"] = node_id
        anchors["support"] = None
        anchors["discussion"] = None
        return
    if canonical_label == "key":
        anchors["key"] = node_id
        anchors["support"] = None
        anchors["discussion"] = None
        return
    if canonical_label == "support":
        anchors["support"] = node_id
        anchors["discussion"] = None
        return
    if canonical_label == "discussion":
        anchors["discussion"] = node_id
        return
    if canonical_label == "counter":
        anchors["discussion"] = None


def _generate_node_id(prefix="node"):
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def _generate_relationship_id():
    return f"rel-{uuid.uuid4().hex[:10]}"

LLM_PROVIDER = os.getenv("LLM_PROVIDER", "deepseek").lower()
mongoDB_key = _load_json("mongoDB_key.json")["key"]

if LLM_PROVIDER == "deepseek":
    if OpenAI is None:
        raise RuntimeError("DeepSeek integration requires openai>=1.0.0; please upgrade the openai python package.")
    llm_api_key = _load_json("deepseek_key.json")["key"]
    model_type = os.getenv("LLM_MODEL", "deepseek-chat")
    deepseek_base_url = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com")
    _llm_client = OpenAI(api_key=llm_api_key, base_url=deepseek_base_url)

    def chat_completion(**kwargs):
        kwargs.setdefault("model", model_type)
        if "messages" not in kwargs:
            raise ValueError("'messages' is required for chat completions")
        return _llm_client.chat.completions.create(**kwargs)
elif LLM_PROVIDER == "openai":
    llm_api_key = _load_json("openai_key.json")["key"]
    model_type = os.getenv("LLM_MODEL", "gpt-3.5-turbo")
    if OpenAI is not None:
        _llm_client = OpenAI(api_key=llm_api_key)

        def chat_completion(**kwargs):
            kwargs.setdefault("model", model_type)
            if "messages" not in kwargs:
                raise ValueError("'messages' is required for chat completions")
            return _llm_client.chat.completions.create(**kwargs)
    elif hasattr(openai, "ChatCompletion"):
        openai.api_key = llm_api_key

        def chat_completion(**kwargs):
            kwargs.setdefault("model", model_type)
            if "messages" not in kwargs:
                raise ValueError("'messages' is required for chat completions")
            return openai.ChatCompletion.create(**kwargs)
    else:
        raise RuntimeError("The installed openai package does not support chat completions. Please install openai>=0.27.0 or the latest 1.x client.")
else:
    raise RuntimeError(f"Unsupported LLM provider: {LLM_PROVIDER}")

# Update your mongoDB key here. You need to create a new mongoDB database called "gptwriting", and create collections called "users" and "interactionData" in the database.
client = MongoClient(mongoDB_key)
db = client.gptwriting


def _plan_doc_key(username, session_id):
    return {"username": username, "sessionId": session_id}


def _get_plan_state(username, session_id, create_if_missing=False):
    if not username or session_id is None:
        return None
    key = _plan_doc_key(username, session_id)
    doc = db.entityPlans.find_one(key)
    if not doc and create_if_missing:
        doc = {
            "username": username,
            "sessionId": session_id,
            "entities": {},
            "relationships": [],
            "updatedAt": datetime.utcnow().isoformat()
        }
        db.entityPlans.insert_one(doc)
    return doc


def _persist_plan_state(username, session_id, entities, relationships):
    key = _plan_doc_key(username, session_id)
    db.entityPlans.update_one(
        key,
        {
            "$set": {
                "entities": entities,
                "relationships": relationships,
                "updatedAt": datetime.utcnow().isoformat()
            }
        },
        upsert=True
    )


def _parse_plan_request(payload):
    username = (payload.get("username") or "").strip()
    session_id = payload.get("sessionId")
    if isinstance(session_id, str) and session_id.isdigit():
        try:
            session_id = int(session_id)
        except Exception:
            pass
    return username, session_id


def _require_plan(payload, create_if_missing=False):
    username, session_id = _parse_plan_request(payload)
    if not username:
        return None, ("username is required", 400)
    if session_id in (None, ""):
        return None, ("sessionId is required", 400)
    plan = _get_plan_state(username, session_id, create_if_missing=create_if_missing)
    if not plan:
        return None, ("plan not found", 404)
    return (username, session_id, plan), None


def _plan_to_dep_graph(entities, relationships):
    graph = {}
    for node_id, entity in entities.items():
        graph[node_id] = {
            "prompt": entity.get("text") or entity.get("prompt") or "",
            "type": entity.get("type", "elaboratedBy"),
            "text": entity.get("text") or entity.get("prompt") or "",
            "children": [],
            "parent": None,
            "metadata": entity.get("metadata", {}),
            "analysis": entity.get("analysis")
        }
        label = entity.get("label")
        if label:
            graph[node_id].setdefault("metadata", {})
            graph[node_id]["metadata"]["label"] = label
    rel_set = set()
    for rel in relationships:
        src = rel.get("source")
        tgt = rel.get("target")
        if not src or not tgt:
            continue
        if src in graph and tgt in graph:
            graph[src]["children"].append(tgt)
            graph[tgt]["parent"] = src
            rel_set.add((src, tgt))
    return graph


def _dep_graph_to_plan(dep_graph):
    entities = {}
    relationships = []
    seen_edges = set()
    for node_id, node in dep_graph.items():
        entities[node_id] = {
            "nodeId": node_id,
            "type": node.get("type", "elaboratedBy"),
            "label": (node.get("metadata") or {}).get("label"),
            "text": node.get("text") or node.get("prompt") or "",
            "metadata": node.get("metadata", {}),
            "analysis": node.get("analysis"),
        }
        for child_id in node.get("children", []):
            edge_key = (node_id, child_id)
            if edge_key in seen_edges:
                continue
            seen_edges.add(edge_key)
            relationships.append(
                {
                    "id": _generate_relationship_id(),
                    "source": node_id,
                    "target": child_id,
                    "type": dep_graph.get(child_id, {}).get("type", "elaboratedBy")
                }
            )
    return entities, relationships


def _normalize_goal_aspects(raw_aspects):
    normalized = []
    for item in raw_aspects:
        title = str(
            item.get("title")
            or item.get("label")
            or item.get("name")
            or item.get("aspect")
            or ""
        ).strip()
        if not title:
            continue
        normalized.append(
            {
                "id": item.get("id") or _generate_node_id("aspect"),
                "title": title,
                "summary": (item.get("summary") or item.get("description") or "").strip(),
                "rationale": (item.get("rationale") or item.get("reason") or "").strip(),
            }
        )
    return normalized


def _normalize_discussion_points(aspects_payload, aspect_lookup):
    normalized = []
    for item in aspects_payload:
        aspect_id = item.get("aspectId") or item.get("id")
        title = item.get("title") or aspect_lookup.get(aspect_id, {}).get("title") or ""
        points = []
        for point in item.get("points", []):
            text = (point.get("text") or point.get("description") or point.get("label") or "").strip()
            if not text:
                continue
            points.append(
                {
                    "id": point.get("id") or _generate_node_id("point"),
                    "aspectId": aspect_id,
                    "text": text,
                    "label": point.get("label"),
                    "rationale": (point.get("rationale") or point.get("reason") or "").strip(),
                    "relationType": point.get("relationType") or point.get("type") or "elaboratedBy",
                }
            )
        normalized.append(
            {
                "aspectId": aspect_id,
                "title": title,
                "points": points,
            }
        )
    return normalized



@app.route("/signup", methods=["POST"])
def signup():
    if request.method == "POST":
        response = request.get_json()
        username = response["username"]
        password = response["password"]
        condition = response["condition"]
        print(f"username: {username}, password: {password}")
        user = db.users.find_one({"username": username})
        if user is not None:
            # return existing user
            return jsonify({"status": "success", "message": "Login successfully", "preload": False, "editorState": "", "flowSlice": "", "editorSlice": "", "taskProblem": "", "taskDescription": ""})
        db.users.insert_one({"username": username, "password": password, "condition": condition, "latestSessionId": -1, "condTopicMapping": {"1": 1, "2": 2, "3": 3, "4": 4, "5": 5}})
        print("Signup successfully")
        return jsonify({"status": "success", "message": "Login successfully", "preload": False, "editorState": "", "flowSlice": "", "editorSlice": "", "taskProblem": "", "taskDescription": ""})

# Only for user logging purpose
@app.route("/login", methods=["POST"])
def login():
    if request.method == "POST":
        response = request.get_json()
        username = response["username"]
        password = response["password"]
        condition = response["condition"]
        print(f"username: {username}, password: {password}")
        user = db.users.find_one({"username": username})
        if user is None:
            print("User not found")
            return jsonify({"status": "fail", "message": "User not found"})
        if user["password"] != password:
            print("Password incorrect")
            return jsonify({"status": "fail", "message": "Password incorrect"})
        print("Login successfully")
        # load state from database

        # Resolve topic id robustly from condition (accept string/number keys)
        # Resolve topic id robustly from condition (accept string/number keys)
        condition_str = str(condition)
        cond_map = user.get("condTopicMapping", {})
        topicId = None
        if isinstance(cond_map, dict):
            topicId = cond_map.get(condition_str)
            if topicId is None and condition in cond_map:
                topicId = cond_map[condition]

        problem = db.problemset.find_one({"id": topicId}) if topicId is not None else None

        if user["latestSessionId"] != -1 and enablePreload:
            state = db.drafts.find_one(
                {"username": username, "sessionId": user["latestSessionId"]})
            return jsonify({"status": "success", "message": "Login successfully", "preload": True, "editorState": state["editorState"] if state and "editorState" in state else "", "flowSlice": state["flowSlice"] if state and "flowSlice" in state else "", "editorSlice": state["editorSlice"] if state and "editorSlice" in state else "", "taskProblem": (problem["topic"] if problem and "topic" in problem else ""), "taskDescription": (problem["description"] if problem and "description" in problem else "")})
        else:
            return jsonify({"status": "success", "message": "Login successfully", "preload": False, "editorState": "", "flowSlice": "", "editorSlice": "", "taskProblem": (problem["topic"] if problem and "topic" in problem else ""), "taskDescription": (problem["description"] if problem and "description" in problem else "")})
@app.route("/logInteractionData", methods=["POST"])
def logInteractionData():
    if request.method == "POST":
        response = request.get_json()
        username = response["username"]
        sessionId = response["sessionId"]
        type = response["type"]
        interactionData = response["interactionData"]
        db.interactionData.insert_one(
            {"username": username, "sessionId": sessionId, "type": type, "interactionData": interactionData})
        return jsonify({"status": "success", "message": "Interaction data logged successfully"})

@app.route("/loadDraft", methods=["POST"])
def loadDraft():
    if request.method == "POST":
        response = request.get_json()
        username = response["username"]
        user = db.users.find_one({"username": username})
        if user is not None:
            sessionId = user["latestSessionId"]
            state = db.drafts.find_one(
                {"username": username, "sessionId": sessionId})
            if state is None:
                print("Draft not found")
                return jsonify({"status": "fail", "message": "Draft not found"})
            print("Draft loaded successfully")
            plan_doc = state.get("planState") or (state.get("draft") or {}).get("planState")
            if not plan_doc:
                plan_doc = _get_plan_state(username, sessionId, create_if_missing=True)
            plan_payload = {
                "entities": plan_doc.get("entities", {}),
                "relationships": plan_doc.get("relationships", []),
                "updatedAt": plan_doc.get("updatedAt")
            } if plan_doc else {"entities": {}, "relationships": []}
            return jsonify({
                "status": "success",
                "message": "Draft loaded successfully",
                "editorState": state.get("editorState", ""),
                "flowSlice": state.get("flowSlice", ""),
                "editorSlice": state.get("editorSlice", ""),
                "depGraph": state.get("depGraph", {}),
                "draft": state.get("draft", {}),
                "planState": plan_payload
            })
        else:
            print("User not found")
            return jsonify({"status": "fail", "message": "User not found"})

@app.route("/saveDraft", methods=["POST"])
def saveDraft():
    if request.method == "POST":
        response = request.get_json()
        username = response["username"]
        sessionId = response["sessionId"]
        draft = response["draft"]
        depGraph = response["depGraph"]
        editorState = response["editorState"]
        flowSlice = response["flowSlice"]
        editorSlice = response["editorSlice"]
        condition = response["condition"]
        # depGraph = json.loads(response["depGraph"])
        plan_state_input = response.get("planState") or draft.get("planState")
        plan_state = plan_state_input or {}
        if not isinstance(plan_state, dict):
            plan_state = {}
        entities = plan_state.get("entities") or {}
        relationships = plan_state.get("relationships") or []
        plan_payload = {
            "entities": entities,
            "relationships": relationships,
            "updatedAt": plan_state.get("updatedAt")
        }
        draft["planState"] = plan_payload
        should_persist_plan = plan_state_input is not None

        db.drafts.replace_one({"username": username, "sessionId": sessionId}, {
                              "username": username, "sessionId": sessionId, "draft": draft, "condition": condition, "depGraph": depGraph, "planState": plan_payload, "editorState": editorState, "flowSlice": flowSlice, "editorSlice": editorSlice}, upsert=True)

        db.users.update_one({"username": username}, { "$set": { "latestSessionId" : sessionId  }})
        if should_persist_plan:
            _persist_plan_state(username, sessionId, plan_payload["entities"], plan_payload["relationships"])

        return jsonify({"status": "success", "message": "Draft saved successfully"})


@app.route("/planState", methods=["GET"])
def load_plan_state():
    username = (request.args.get("username") or "").strip()
    session_id = request.args.get("sessionId")
    if isinstance(session_id, str) and session_id.isdigit():
        session_id = int(session_id)
    if not username or session_id in (None, ""):
        return jsonify({"status": "fail", "message": "username and sessionId are required"}), 400
    plan = _get_plan_state(username, session_id, create_if_missing=True)
    payload = {
        "entities": plan.get("entities", {}),
        "relationships": plan.get("relationships", []),
        "updatedAt": plan.get("updatedAt")
    } if plan else {"entities": {}, "relationships": []}
    return jsonify({"status": "success", "plan": payload})


@app.route("/entities", methods=["POST"])
def create_or_update_entity():
    payload = request.get_json() or {}
    ctx, err = _require_plan(payload, create_if_missing=True)
    if err:
        message, code = err
        return jsonify({"status": "fail", "message": message}), code
    username, session_id, plan = ctx
    entity_payload = payload.get("entity") or {}
    node_id = entity_payload.get("nodeId") or _generate_node_id()
    entities = plan.get("entities") or {}
    existing = entities.get(node_id, {})
    merged_metadata = existing.get("metadata", {}).copy()
    merged_metadata.update(entity_payload.get("metadata", {}))
    analysis = entity_payload.get("analysis", existing.get("analysis"))
    entities[node_id] = {
        "nodeId": node_id,
        "type": entity_payload.get("type", existing.get("type", "elaboratedBy")),
        "label": entity_payload.get("label", existing.get("label")),
        "text": entity_payload.get("text", existing.get("text", "")),
        "metadata": merged_metadata,
        "analysis": analysis
    }
    relationships = plan.get("relationships") or []
    _persist_plan_state(username, session_id, entities, relationships)
    return jsonify({"status": "success", "entity": entities[node_id], "plan": {"entities": entities, "relationships": relationships}})


@app.route("/entities/<node_id>", methods=["PUT", "DELETE"])
def mutate_entity(node_id):
    payload = request.get_json() or {}
    ctx, err = _require_plan(payload, create_if_missing=True)
    if err:
        message, code = err
        return jsonify({"status": "fail", "message": message}), code
    username, session_id, plan = ctx
    entities = plan.get("entities") or {}
    relationships = plan.get("relationships") or []
    if node_id not in entities:
        return jsonify({"status": "fail", "message": "Entity not found"}), 404
    if request.method == "PUT":
        updates = payload.get("entity") or {}
        entity = entities[node_id]
        for key in ["type", "label", "text"]:
            if updates.get(key) is not None:
                entity[key] = updates[key]
        if updates.get("metadata"):
            entity.setdefault("metadata", {}).update(updates["metadata"])
        if updates.get("analysis") is not None:
            entity["analysis"] = updates["analysis"]
    else:
        entities.pop(node_id, None)
        relationships = [rel for rel in relationships if rel.get("source") != node_id and rel.get("target") != node_id]
    _persist_plan_state(username, session_id, entities, relationships)
    return jsonify({"status": "success", "plan": {"entities": entities, "relationships": relationships}})


@app.route("/relationships", methods=["POST"])
def create_relationship():
    payload = request.get_json() or {}
    ctx, err = _require_plan(payload, create_if_missing=True)
    if err:
        message, code = err
        return jsonify({"status": "fail", "message": message}), code
    username, session_id, plan = ctx
    entities = plan.get("entities") or {}
    relationships = plan.get("relationships") or []
    source = payload.get("source")
    target = payload.get("target")
    rel_type = payload.get("type", "elaboratedBy")
    if source not in entities or target not in entities:
        return jsonify({"status": "fail", "message": "Invalid source or target"}), 400
    rel_id = _generate_relationship_id()
    relationships.append(
        {"id": rel_id, "source": source, "target": target, "type": rel_type, "metadata": payload.get("metadata", {})}
    )
    _persist_plan_state(username, session_id, entities, relationships)
    return jsonify({"status": "success", "relationship": relationships[-1], "plan": {"entities": entities, "relationships": relationships}})


@app.route("/relationships/<rel_id>", methods=["DELETE"])
def delete_relationship(rel_id):
    payload = request.get_json() or {}
    ctx, err = _require_plan(payload, create_if_missing=True)
    if err:
        message, code = err
        return jsonify({"status": "fail", "message": message}), code
    username, session_id, plan = ctx
    entities = plan.get("entities") or {}
    relationships = plan.get("relationships") or []
    new_relationships = [rel for rel in relationships if rel.get("id") != rel_id]
    if len(new_relationships) == len(relationships):
        return jsonify({"status": "fail", "message": "Relationship not found"}), 404
    _persist_plan_state(username, session_id, entities, new_relationships)
    return jsonify({"status": "success", "plan": {"entities": entities, "relationships": new_relationships}})


def _plan_summary_for_prompt(plan, node_ids=None):
    summary = []
    for node_id, entity in (plan.get("entities") or {}).items():
        if node_ids and node_id not in node_ids:
            continue
        summary.append(
            {
                "nodeId": node_id,
                "type": entity.get("type"),
                "label": entity.get("label"),
                "text": entity.get("text"),
                "analysis": entity.get("analysis"),
            }
        )
    return summary


@app.route("/analyzePlan", methods=["POST"])
def analyze_plan():
    payload = request.get_json() or {}
    ctx, err = _require_plan(payload, create_if_missing=True)
    if err:
        message, code = err
        return jsonify({"status": "fail", "message": message}), code
    username, session_id, plan = ctx
    node_ids = payload.get("nodeIds")
    summary = _plan_summary_for_prompt(plan, node_ids=node_ids)
    if not summary:
        return jsonify({"status": "fail", "message": "No entities to analyze."}), 400
    instructions = payload.get("instructions", "")
    user_prompt = f"""You are an argumentative writing tutor. Given the current plan nodes below, produce reasoning details for each node. Respond with a JSON array where every item has:
- nodeId
- supportingEvidence: array of strings
- counterArguments: array of strings
- weaknesses: array of strings describing logical issues
- reasoning: array of objects with 'step' and 'result'

Plan nodes:
{json.dumps(summary, ensure_ascii=False, indent=2)}

{instructions if instructions else ""}
Make sure the JSON array is valid."""
    try:
        response = chat_completion(
            messages=[
                {"role": "system", "content": "You analyze argumentative writing plans and return structured reasoning."},
                {"role": "user", "content": user_prompt}
            ],
            temperature=0.4,
            max_tokens=1500
        )
        raw = response.choices[0].message.content.strip()
        analysis = _extract_json_from_response(raw)
    except Exception as exc:
        print("[analyzePlan] error", exc)
        return jsonify({"status": "fail", "message": "Unable to analyze plan."}), 500
    entities = plan.get("entities") or {}
    for entry in analysis:
        node_id = entry.get("nodeId")
        if node_id in entities:
            entities[node_id].setdefault("analysis", {})
            entities[node_id]["analysis"]["supportingEvidence"] = entry.get("supportingEvidence", [])
            entities[node_id]["analysis"]["counterArguments"] = entry.get("counterArguments", [])
            entities[node_id]["analysis"]["weaknesses"] = entry.get("weaknesses", [])
            entities[node_id]["analysis"]["reasoning"] = entry.get("reasoning", [])
    relationships = plan.get("relationships") or []
    _persist_plan_state(username, session_id, entities, relationships)
    return jsonify({"status": "success", "analysis": analysis, "plan": {"entities": entities, "relationships": relationships}})


@app.route("/cotExpand", methods=["POST"])
def cot_expand():
    payload = request.get_json() or {}
    ctx, err = _require_plan(payload, create_if_missing=True)
    if err:
        message, code = err
        return jsonify({"status": "fail", "message": message}), code
    username, session_id, plan = ctx
    node_id = payload.get("nodeId")
    custom_text = payload.get("text")
    entity_text = ""
    if node_id:
        entity = (plan.get("entities") or {}).get(node_id)
        if not entity:
            return jsonify({"status": "fail", "message": "Node not found"}), 404
        entity_text = entity.get("text") or ""
    elif custom_text:
        entity_text = custom_text
    else:
        return jsonify({"status": "fail", "message": "nodeId or text is required."}), 400
    prompt = payload.get("prompt") or ""
    user_prompt = f"""Consider the following argumentative point:
{entity_text}

{prompt}

Produce a JSON object with:
- nodeId: the provided nodeId or \"generated\"
- type: inferred label such as supportingEvidence, counterArgument, elaboration
- text: rewritten insight
- reasoning: array of steps with 'step' and 'result'
- counterArguments: array of strings
- weaknesses: array of strings
"""
    try:
        response = chat_completion(
            messages=[
                {"role": "system", "content": "You expand argumentative ideas using chain-of-thought reasoning and reply in JSON."},
                {"role": "user", "content": user_prompt}
            ],
            temperature=0.5,
            max_tokens=900
        )
        raw = response.choices[0].message.content.strip()
        payload_json = _extract_json_from_response(raw)
    except Exception as exc:
        print("[cotExpand] error", exc)
        return jsonify({"status": "fail", "message": "Unable to expand node."}), 500
    return jsonify({"status": "success", "expansion": payload_json})


@app.route("/syncFromGraph", methods=["POST"])
def sync_from_graph():
    payload = request.get_json() or {}
    ctx, err = _require_plan(payload, create_if_missing=True)
    if err:
        message, code = err
        return jsonify({"status": "fail", "message": message}), code
    username, session_id, _ = ctx
    entities_payload = payload.get("entities")
    relationships_payload = payload.get("relationships")
    if not entities_payload or relationships_payload is None:
        dep_graph = payload.get("dependencyGraph") or {}
        entities_payload, relationships_payload = _dep_graph_to_plan(dep_graph)
    _persist_plan_state(username, session_id, entities_payload or {}, relationships_payload or [])
    return jsonify({"status": "success", "plan": {"entities": entities_payload or {}, "relationships": relationships_payload or []}})


@app.route("/syncFromText", methods=["POST"])
def sync_from_text():
    payload = request.get_json() or {}
    ctx, err = _require_plan(payload, create_if_missing=True)
    if err:
        message, code = err
        return jsonify({"status": "fail", "message": message}), code
    username, session_id, _ = ctx
    text = (payload.get("text") or "").strip()
    segments = payload.get("segments") or []
    if not text:
        return jsonify({"status": "fail", "message": "text is required"}), 400
    proxy_request = {"text": text, "segments": segments}
    with app.test_request_context("/suggestGraphFromText", method="POST", json=proxy_request):
        graph_response = suggest_graph_from_text()
    graph_data = graph_response.get_json()
    if graph_response.status_code != 200 or graph_data.get("status") == "fail":
        return graph_response
    dep_graph = graph_data.get("depGraph", {})
    entities, relationships = _dep_graph_to_plan(dep_graph)
    _persist_plan_state(username, session_id, entities, relationships)
    return jsonify({"status": "success", "plan": {"entities": entities, "relationships": relationships}, "rootKey": graph_data.get("rootKey"), "segmentNodeMap": graph_data.get("segmentNodeMap")})


@app.route("/goalElaborate", methods=["POST"])
def goal_elaborate():
    payload = request.get_json() or {}
    text = (payload.get("text") or "").strip()
    if not text:
        return jsonify({"status": "fail", "message": "text is required"}), 400
    count = int(payload.get("count", 4))
    count = max(2, min(count, 6))
    prompt = f"""You are a writing coach helping students brainstorm hierarchical writing goals. Given the following argument excerpt:
<<<{text}>>>

List {count} key aspects or angles the writer should cover to strengthen the argument. Each aspect must include a short summary and a brief rationale of why it matters. Respond as JSON array like:
[{{"id":"aspect-1","title":"...","summary":"...","rationale":"..."}}]
Only output valid JSON."""
    try:
        response = chat_completion(
            messages=[
                {"role": "system", "content": "You provide structured suggestions for argumentative writing plans."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.4,
            max_tokens=900
        )
        raw = response.choices[0].message.content.strip()
        aspects_payload = _extract_json_from_response(raw)
    except Exception as exc:
        print("[goalElaborate] error", exc)
        return jsonify({"status": "fail", "message": "Unable to generate aspects."}), 500
    aspects = _normalize_goal_aspects(aspects_payload if isinstance(aspects_payload, list) else [])
    return jsonify({"status": "success", "aspects": aspects})


@app.route("/goalDiscussionPoints", methods=["POST"])
def goal_discussion_points():
    payload = request.get_json() or {}
    text = (payload.get("text") or "").strip()
    aspects = payload.get("aspects") or []
    if not text or not aspects:
        return jsonify({"status": "fail", "message": "text and aspects are required"}), 400
    normalized_aspects = _normalize_goal_aspects(aspects)
    if not normalized_aspects:
        return jsonify({"status": "fail", "message": "No valid aspects provided."}), 400
    aspect_summary = "\n".join(
        f"- {item['title']}: {item['summary'] or 'key aspect'}" for item in normalized_aspects
    )
    prompt = f"""Consider the argument:
<<<{text}>>>

For each of the following key aspects, propose 2-3 concrete discussion points the writer could explore to strengthen the argument. For each point include a short rationale. Return JSON array like:
[{{"aspectId":"...","title":"...","points":[{{"id":"...","text":"...","rationale":"...","relationType":"elaboratedBy"}}]}}]

Key aspects:
{aspect_summary}"""
    try:
        response = chat_completion(
            messages=[
                {"role": "system", "content": "You suggest discussion points for argumentative writing plans in JSON."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.45,
            max_tokens=1300
        )
        raw = response.choices[0].message.content.strip()
        points_payload = _extract_json_from_response(raw)
    except Exception as exc:
        print("[goalDiscussionPoints] error", exc)
        return jsonify({"status": "fail", "message": "Unable to generate discussion points."}), 500
    aspect_lookup = {item["id"]: item for item in normalized_aspects}
    normalized_points = _normalize_discussion_points(
        points_payload if isinstance(points_payload, list) else [],
        aspect_lookup
    )
    return jsonify({"status": "success", "aspects": normalized_points})


@app.route("/goalApply", methods=["POST"])
def goal_apply():
    payload = request.get_json() or {}
    ctx, err = _require_plan(payload, create_if_missing=True)
    if err:
        message, code = err
        return jsonify({"status": "fail", "message": message}), code
    username, session_id, plan = ctx
    aspects_payload = payload.get("aspects") or []
    if not aspects_payload:
        return jsonify({"status": "fail", "message": "No aspects provided."}), 400
    parent_id = payload.get("parentNodeId")
    entities = plan.get("entities") or {}
    relationships = plan.get("relationships") or []

    def ensure_root():
        for node_id, entity in entities.items():
            if entity.get("type") == "root":
                return node_id
        root_id = _generate_node_id("root")
        entities[root_id] = {
            "nodeId": root_id,
            "type": "root",
            "label": "main",
            "text": payload.get("rootLabel", "Central claim"),
            "metadata": {}
        }
        return root_id

    if not parent_id or parent_id not in entities:
        parent_id = ensure_root()

    def append_relationship(source, target, rel_type):
        relationships.append(
            {
                "id": _generate_relationship_id(),
                "source": source,
                "target": target,
                "type": rel_type,
                "metadata": {}
            }
        )

    for aspect in aspects_payload:
        title = (aspect.get("title") or "").strip()
        if not title:
            continue
        aspect_id = aspect.get("id") or _generate_node_id("aspect")
        entities[aspect_id] = {
            "nodeId": aspect_id,
            "type": aspect.get("type", "featuredBy"),
            "label": (aspect.get("label") or "key"),
            "text": title,
            "metadata": {"summary": aspect.get("summary"), "rationale": aspect.get("rationale")},
        }
        append_relationship(parent_id, aspect_id, "featuredBy")
        for point in aspect.get("discussionPoints") or []:
            point_text = (point.get("text") or "").strip()
            if not point_text:
                continue
            point_id = point.get("id") or _generate_node_id("discussion")
            rel_type = point.get("relationType") or "elaboratedBy"
            entities[point_id] = {
                "nodeId": point_id,
                "type": rel_type,
                "label": point.get("label") or "discussion",
                "text": point_text,
                "metadata": {"rationale": point.get("rationale")},
            }
            append_relationship(aspect_id, point_id, rel_type)

    _persist_plan_state(username, session_id, entities, relationships)
    return jsonify({"status": "success", "plan": {"entities": entities, "relationships": relationships}})


@app.route("/argumentativeSparks", methods=["POST"])
def argumentative_sparks():
    payload = request.get_json() or {}
    text = (payload.get("text") or "").strip()
    mode = (payload.get("mode") or "counter").lower()
    if not text:
        return jsonify({"status": "fail", "message": "text is required"}), 400
    prompt_type = "counter"
    if mode in ("weakness", "logical", "fallacy"):
        prompt_type = "weakness"
    elif mode in ("evidence", "support"):
        prompt_type = "evidence"
    if prompt_type == "counter":
        instruction = """You are an argumentative writing coach. For the provided statement, list potential counterarguments that could challenge it. Respond with a JSON array where each item has: id, text, reason."""
    elif prompt_type == "weakness":
        instruction = """You identify logical weaknesses in arguments. Given the text, point out possible logical fallacies or weak reasoning. Respond with JSON array items: {id, text, reason}."""
    else:
        instruction = """You suggest supporting evidence for argumentative claims. Provide concrete examples or references that could back up the statement. Respond with a JSON array where each item has: id, text, reason."""
    prompt = f"""{instruction}

Statement:
<<<{text}>>>

Output only valid JSON array."""
    try:
        response = chat_completion(
            messages=[
                {"role": "system", "content": "You provide structured argumentative suggestions in JSON."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.4,
            max_tokens=800
        )
        raw = response.choices[0].message.content.strip()
        sparks = _extract_json_from_response(raw)
    except Exception as exc:
        print("[argumentativeSparks] error", exc)
        return jsonify({"status": "fail", "message": "Unable to generate sparks."}), 500
    results = []
    if isinstance(sparks, list):
        for item in sparks:
            text_value = str(item.get("text") or item.get("suggestion") or "").strip()
            if not text_value:
                continue
            results.append(
                {
                    "id": item.get("id") or _generate_node_id("spark"),
                    "text": text_value,
                    "reason": (item.get("reason") or item.get("rationale") or "").strip(),
                    "label": item.get("label")
                }
            )
    return jsonify({"status": "success", "sparks": results})


def implementSupportingArgument(supportingArgument, argumentSupported):

    if test:
        return "This is a test mode response (SA)"

    messages = [
        {"role": "system", "content": "You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to support an argument by considering a provided supporting argument."},
        {"role": "user", "content": f'''Please write a paragraph that supports the argument: "{argumentSupported}" by realizing the following kind of supporting evidence: "{supportingArgument}"'''},
    ]

    # prompt = f'''Please list the counter arguments that can challenge the argument: "Houston is a good city because it has a convenient transportaion and afforable living cost"'''
    response = chat_completion(
        model=model_type,
        messages=messages,
        temperature=tempature,
        max_tokens=max_tokens
    )

    return response.choices[0].message.content.strip().replace("\n", " ")


def implementCounterArgument(keyword, counterArgument, argumentAttacked):

    print("called implementCounterArgument")

    if test:
        return "This is a test mode response (CA)"

    messages = [
        {"role": "system", "content": "You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to argue against an argument by considering a provided counter argument."},
        {"role": "user", "content": f'''Please write a paragraph that argues against the argument: "{argumentAttacked}" by considering the following counter argument: "{counterArgument}" from the perspective of {keyword}'''},
    ]

    # prompt = f'''Please list the counter arguments that can challenge the argument: "Houston is a good city because it has a convenient transportaion and afforable living cost"'''
    response = chat_completion(
        model=model_type,
        messages=messages,
        temperature=tempature,
        max_tokens=max_tokens
    )

    return response.choices[0].message.content.strip().replace("\n", " ")


def implementElaboration(prompt, context):

    if test:
        return "This is a test mode response (Elaboration)"

    messages = [
        {"role": "system", "content": f'''You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to elaborate on a particular given discussion point to support my argument.'''},
        {"role": "user", "content": f'''Please write a paragraph that elaborates on my argument "{context}" by considering the following discussion point "{prompt}":'''}
    ]

    response = chat_completion(
        model=model_type,
        messages=messages,
        temperature=tempature,
        max_tokens=max_tokens
    )

    return response.choices[0].message.content.strip().replace("\n", " ")


def generateStartingSentence(keyword, discussionPoints, globalContext):

    if test:
        return "This is a test mode response (Starting Sentence)"

    messages = [
        {"role": "system", "content": f'''You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to write a starting sentence of the paragraph that support user's argument from a particular perspective.'''},
        {"role": "user", "content": f'''Write a starting sentence for the paragraph that elaborates on the argument {globalContext} from the perspective of {keyword}'''}
    ]

    response = chat_completion(
        model=model_type,
        messages=messages,
        temperature=tempature,
        max_tokens=max_tokens
    )

    return response.choices[0].message.content.strip().replace("\n", " ")


@app.route("/implementTopicSentence", methods=["POST"])
def implementTopicSentence():
    if test:
        return "This is a test mode response (Topic Sentence)"

    response = request.get_json()
    prompt = response['prompt']

    messages = [
        {"role": "system", "content": f'''You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to elaborate on a particular given discussion point to support my argument.'''},
        {"role": "user", "content": f'''Please write a sentence that claim my argument "{prompt}":'''}
    ]

    response = chat_completion(
        model=model_type,
        messages=messages,
        temperature=tempature,
        max_tokens=max_tokens
    )

    res = {
            "response": response.choices[0].message.content.strip().replace("\n", " ")
    }

    return jsonify(res)


def generateTopicSentence(prompt, context):
    if test:
        return "This is a test mode response (Elaboration)"

    messages = [
        {"role": "system", "content": f'''You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to elaborate on a particular given discussion point to support my argument.'''},
        {"role": "user", "content": f'''Please write a sentence that claim my argument "{prompt}":'''}
    ]

    response = chat_completion(
        model=model_type,
        messages=messages,
        temperature=tempature,
        max_tokens=max_tokens
    )

    return response.choices[0].message.content.strip().replace("\n", " ")

@app.route("/implementCounterArgument", methods=["POST"])
def gpt_implement_counter_argument():

    if test:
        return "This is a test mode response (Starting Sentence)"

    if request.method == "POST":
        response = request.get_json()
        counterArgument = response["prompt"]
        argumentAttacked = response["context"]

        messages = [
            {"role": "system", "content": "You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to argue against an argument by considering a provided counter argument."},
            {"role": "user", "content": f'''Plesae write a paragraph that argues against the argument: "{argumentAttacked}" by considering the following counter argument: "{counterArgument}"'''},
        ]

        # prompt = f'''Please list the counter arguments that can challenge the argument: "Houston is a good city because it has a convenient transportaion and afforable living cost"'''
        response = chat_completion(
            model=model_type,
            messages=messages,
            temperature=tempature,
            max_tokens=max_tokens
        )

        res = {
            "response": response.choices[0].message.content.strip().replace("\n", " ")
        }

        return jsonify(res)


@app.route("/implementSupportingArgument", methods=["POST"])
def gpt_implement_supporting_argument():

    if test:
        return "This is a test mode response (Starting Sentence)"

    if request.method == "POST":
        response = request.get_json()
        supportingArgument = response["prompt"]
        argumentSupported = response["context"]

        messages = [
            {"role": "system", "content": "You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to support an argument by considering a provided supporting argument."},
            {"role": "user", "content": f'''Please write a paragraph that supports the argument: "{argumentSupported}" by realizing the following kind of supporting evidence: "{supportingArgument}"'''},
        ]

        # prompt = f'''Please list the counter arguments that can challenge the argument: "Houston is a good city because it has a convenient transportaion and afforable living cost"'''
        response = chat_completion(
            model=model_type,
            messages=messages,
            temperature=tempature,
            max_tokens=max_tokens
        )

        res = {
            "response": response.choices[0].message.content.strip().replace("\n", " ")
        }

        return jsonify(res)


@app.route("/implementElaboration", methods=["POST"])
def gpt_implement_elaboration():

    if test:
        return "This is a test mode response (Starting Sentence)"

    if request.method == "POST":
        response = request.get_json()
        prompt = response["prompt"]
        context = response["context"]

        messages = [
            {"role": "system", "content": f'''You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to elaborate on a particular given discussion point to support my argument.'''},
            {"role": "user", "content": f'''Please write a paragraph that elaborates on my argument "{context}" by considering the following discussion point "{prompt}":'''}
        ]

        response = chat_completion(
            model=model_type,
            messages=messages,
            temperature=tempature,
            max_tokens=max_tokens
        )

        res = {
            "response": response.choices[0].message.content.strip().replace("\n", " ")
        }

        return jsonify(res)


@app.route("/implementKeyword", methods=["POST"])
def gpt_keyword_sentence():

    if test:
        return "This is a test mode response (Starting Sentence)"

    if request.method == "POST":
        response = request.get_json()
        prompt = response["prompt"]
        context = response["context"]

        print("[implement keyword] request: ", response)

        messages = [
            {"role": "system", "content": f'''You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to write a starting sentence of the paragrah that support user's argument from a particular perspective.'''},
            {"role": "user", "content": f'''Write a starting sentence for the paragraph that elaborates on the argument {context} from the perspective of {prompt}'''}
        ]

        response = chat_completion(
            model=model_type,
            messages=messages,
            temperature=tempature,
            max_tokens=max_tokens
        )

        res = {
            "response": response.choices[0].message.content.strip().replace("\n", " ")
        }

        return jsonify(res)


@app.route("/", methods=["GET", "POST"])
def gpt_inference():
    if request.method == "GET":
        prompt = request.args.get("prompt", "")
        response = chat_completion(
            model=model_type,
            messages=[{"role": "user", "content": prompt}],
            temperature=tempature,
            max_tokens=max_tokens
        )
        content = response.choices[0].message.content.strip()
        print(f"response: {content}")
        res = {
            "response": content
        }
        return jsonify(res)

        return jsonify(res)


@app.route("/keyword", methods=["POST"])
def gpt_fetch_keywords():

    print("[keyword] request: ", request)
    # test mode
    if test == True:
        return jsonify({"response": ["Quality of life", "Economy", "Population", "Education", "Location", "Safety", "Job opportunity"]})

    if request.method == "POST":
        response = request.get_json()
        prompt = response["prompt"]

#         elaborate_example = '''
# Aspects for for elaborating: "Houston is a good city":
# 1. Quality of life
# 2. Economy
# 3. Population
# 4. Education
# 5. Location
# 6. Safety
# 7. Job opportunity

# Aspects for elaborating: "Computer Science is a good major":
# 1. Social demand
# 2. Job opportunity
# 3. Promise
# 4. Salary
# 5. Enrollment
# 6. Popularity
# 7. Job security
#         '''

#         evidence_example = '''
# Types of evidence for supporting: "South Bend is a great city to live in in terms of cost of living":
# 1. Cost of living index
# 2. Average rent prices
# 3. Cost of goods and services
# 4. Average salary
# 5. Testimonials
# 6. Job opportunities
#         '''

        print(f"prompt: {prompt}")

        messages = [
            {"role": "system", "content": "You are a helpful writing assistant. You are given a argument and need to think of key aspects to elaborate on or evidence to support the argument."},
            {"role": "user", "content": '''Please list key aspects that are worth to discuss in order to support argument: "Houston is a good city"'''},
            {"role": "assistant", "content": '''
1. Quality of life
2. Economy
3. Population
4. Education
5. Location
6. Safety
7. Job opportunity'''},
            {"role": "user", "content": '''Please list key aspects that are worth to discuss in order to support argument: "Computer Science is a good major"'''},
            {"role": "assistant", "content": '''
1. Social demand
2. Job opportunity
3. Promise
4. Salary
5. Enrollment
6. Popularity
7. Job security'''},
            {"role": "user", "content": f'''Please list key aspects that are worth to discuss in order to support argument: "{prompt}"'''},
        ]

        # if mode == "elaborate":
        #     prompt = elaborate_example + "\n\n" + "Aspects for elaborating: " + prompt
        # if mode == "evidence":
        #     prompt = evidence_example + "\n\n" + "Types of evidence for supporting: " + prompt

        response = chat_completion(
            model=model_type,
            messages=messages,
            temperature=tempature,
            max_tokens=max_tokens
        )

        res = response.choices[0].message.content.strip()

        print(f"response: {res}")
        keywords = []
        # get the keyword part of the response
        res = res.strip().splitlines()
        for index, r in enumerate(res):
            if len(r) == 0:
                continue
            if index == 0 and not r[0].isdigit():
                continue
            pattern = r"^\d{1,2}. ?(.*)|^- ?(.*)|(.*)"
            # only consider the first match, findall returns the matched part for each group in the first match
            keyword = re.findall(pattern, r)[0]
            keyword = [k for k in keyword if len(k) > 0][0]

            if keyword is None:
                continue

            if any(x in [":", "-"] for x in keyword):
                keyword = keyword.split(":")[0]
            keywords.append(keyword)

        print(f"returned keywords: {keywords}")

        res = {
            "response": keywords
        }
        return jsonify(res)


@app.route("/analyzeSegments", methods=["POST"])
def analyze_segments():
    payload = request.get_json() or {}
    text = (payload.get("text") or "").strip()
    
    # Do not normalize line endings, as this causes offset mismatches with the frontend
    # text = text.replace('\r\n', '\n').replace('\r', '\n')
    
    if len(text) == 0:
        return jsonify({"status": "fail", "message": "text is required"}), 400

    allowed_labels = payload.get("labels") or [
        "main",
        "key",
        "support",
        "evidence",
        "discussion",
        "counter",
        "counter_evidence",
        "conclusion"
    ]
    allowed_labels_str = ", ".join(allowed_labels)
    # Increased max limit to prevent truncation of long texts
    max_segments = max(1, min(int(payload.get("maxSegments", 50)), 200))
    sentences, chunks = _split_sentences_with_offsets(text, max_sentences=25)

    def _analyze_chunk(chunk_text, sentence_cap):
        system_prompt = """You are VISAR, an expert in argumentative essay analysis (Toulmin model). Your job is to label every sentence in a student's essay with EXACTLY one structural role so the writer can convert their prose into a mind map.

You MUST follow the label definitions below precisely. Pay attention to the boundary cases — these are where most mistakes happen."""

        user_prompt = f"""Text to analyse:
<<<{chunk_text}>>>

═══════════════════════════════════════════════════════════════
LABEL DEFINITIONS — read carefully before labelling
═══════════════════════════════════════════════════════════════

1. **main** — The author's OPENING thesis (the central claim stated near
   the start of the essay).
   • The opening sentence(s) that state the writer's overall position
     (e.g. "I believe X is necessary because Y, Z, and W").
   ✗ Do NOT use `main` for closing summary sentences — those are `conclusion`.
   ✗ Do NOT use `main` for sub-arguments introduced mid-essay — those are `key`.

2. **conclusion** — The CLOSING summary that wraps up the essay.
   • Closing sentences that summarise / restate the overall position
     at the END of the essay.
   • Markers: "In conclusion,", "To sum up,", "Overall,", "In summary,",
     "Therefore, [thesis] should be [recommendation]".
   • The ENTIRE final paragraph is usually `conclusion` — including
     restated claims, summarising statements, and final recommendations.
   ✓ "In conclusion, banning smartphones helps students concentrate." → conclusion
   ✓ "Schools should set clear rules to limit phone use." → conclusion
     (final recommendation, still part of the closing)
   ✗ Do NOT split the conclusion into `main` + `key` — keep them all as
     `conclusion`.

3. **key** — A new sub-argument supporting the main thesis (in BODY
   paragraphs, NOT the conclusion).
   • Typically opens a body paragraph.
   • Markers: "Firstly,", "Secondly,", "Moreover,", "Another reason is",
     "One key point is".
   • Maximum 2 per paragraph.
   ✗ Do NOT label every topic sentence as `key` — only when it
     introduces a NEW major angle.
   ✗ Do NOT label sentences in the conclusion paragraph as `key`.

4. **support** — Facts, data, examples, studies, or summarising
   sentences that BACK UP a `key` point.
   • Markers: "For example,", "A 2024 study found...", "Research shows...",
     "For instance,", numbers/percentages, named studies/institutions.
   • ALSO INCLUDE summary sentences inside an evidence block
     (e.g. "Therefore, limiting phones helps students focus.").
   ✓ Three consecutive evidence sentences are all `support`.

5. **counter** — A sentence that ANTICIPATES or STATES an opposing
   viewpoint that the author will then refute.
   • Markers: "However, opponents argue...", "Supporters of X claim...",
     "One might object that...", "Critics contend...".
   ✗ Do NOT use `counter` for mere contrasts ("Unlike X, Y is...").
   ✗ Do NOT use `counter` for the AUTHOR's own concession or rebuttal.

6. **counter_evidence** — Facts/examples cited BY the opposing side.
   • Same shape as `support` but supporting the opposing viewpoint.
   • Markers: "Opponents point to a study showing...", "Critics cite the
     case of...".
   • Often appears RIGHT AFTER a `counter` sentence.

7. **discussion** — The author's REBUTTAL of a counter, a CONCESSION,
   ANALYSIS, or a LINKING sentence between ideas.
   • Markers: "While this is true, ...", "This shows that...",
     "It is worth noting that...", "Although X, Y...".
   ✓ Use this for sentences that REFUTE a `counter` ("While this is true,
     these benefits can be achieved through controlled use").
   ✗ Do NOT use `discussion` as a default — pick the most specific label.

8. **draft** — Incomplete or unclassifiable content (rarely used).

═══════════════════════════════════════════════════════════════
WORKED EXAMPLE — study this carefully
═══════════════════════════════════════════════════════════════

Sentence: "I believe strict restrictions on phone use are necessary."
→ main (opening thesis at start of essay)

Sentence: "Firstly, smartphones are major distractions during lessons."
→ key (introduces a body sub-argument with "Firstly")

Sentence: "A 2024 study by Cambridge found students without phones scored 15% higher."
→ support (cites a study with data)

Sentence: "Limiting phones helps students stay focused."
→ support (summarises the evidence block — STILL counts as support)

Sentence: "However, supporters argue that phones are useful learning tools."
→ counter ("However, supporters argue" = opposing view)

Sentence: "While this is true, these benefits can be achieved through controlled use."
→ discussion (author's rebuttal of the counter — NOT counter itself)

Sentence: "In conclusion, banning smartphones helps students concentrate."
→ conclusion (closing summary — NOT main, NOT key)

Sentence: "Schools should set clear rules to limit phone use during lessons."
→ conclusion (final recommendation — still part of the conclusion paragraph)

═══════════════════════════════════════════════════════════════
RULES
═══════════════════════════════════════════════════════════════

• Split the passage into complete sentences (ends with . ? ! 。 ！ ？ or
  blank line). Each sentence gets EXACTLY one label.
• Allowed labels: [{allowed_labels_str}].
• If you see "In conclusion", "To sum up", "Overall", "In summary" or any
  closing marker, EVERY sentence from that point until the end of the
  text should be `conclusion`.
• Provide start/end character offsets relative to the provided text.
• Provide a short `reason` (≤15 words) explaining your choice.
• Respond with JSON ONLY (no prose, no markdown fences). Format:
[
  {{"label":"main","text":"...","reason":"Opening thesis","start":0,"end":40}},
  {{"label":"key","text":"...","reason":"Introduces sub-argument","start":41,"end":80}}
]

Limit the array to {sentence_cap} items."""
        response = chat_completion(
          messages=[
              {"role": "system", "content": system_prompt},
              {"role": "user", "content": user_prompt}
          ],
          temperature=0.2,
          max_tokens=2048
        )
        raw = response.choices[0].message.content.strip()
        print("[analyzeSegments raw]", raw[:4000])
        parsed = _extract_json_from_response(raw)
        if isinstance(parsed, list):
            return _normalize_segment_labels(parsed, allowed_labels)
        return parsed

    all_segments = []
    try:
        if len(sentences) <= 30:
            segments_payload = _analyze_chunk(text, max_segments)
            if not isinstance(segments_payload, list):
                raise ValueError("Model did not return a list.")
            for seg in segments_payload[:max_segments]:
                if not isinstance(seg, dict):
                    continue
                seg.setdefault("text", "")
                seg.setdefault("label", "unknown")
                seg.setdefault("reason", "")
                all_segments.append(_ensure_segment_positions(seg, text))
        else:
            for chunk_start, chunk_end, span_batch in chunks:
                chunk_text = text[chunk_start:chunk_end]
                cap = min(max_segments, len(span_batch) + 2)
                try:
                    chunk_segments = _analyze_chunk(chunk_text, cap)
                    if not isinstance(chunk_segments, list):
                        raise ValueError("Model did not return a list.")
                except Exception as exc:
                    print("[analyzeSegments chunk] error", exc)
                    chunk_segments = _fallback_segments(chunk_text, allowed_labels)
                for seg in chunk_segments:
                    if not isinstance(seg, dict):
                        continue
                    seg.setdefault("text", "")
                    seg.setdefault("label", "unknown")
                    seg.setdefault("reason", "")
                    seg = _ensure_segment_positions(seg, chunk_text)
                    seg["start"] += chunk_start
                    seg["end"] += chunk_start
                    all_segments.append(seg)
            if not all_segments:
                all_segments = _fallback_segments(text, allowed_labels)
            all_segments = all_segments[:max_segments]
    except Exception as exc:
        print("[analyzeSegments fatal] error", exc)
        all_segments = _fallback_segments(text, allowed_labels)

    all_segments = _normalize_segment_labels(all_segments, allowed_labels, text=text)
    return jsonify({"segments": all_segments})


@app.route("/suggestGraphFromText", methods=["POST"])
def suggest_graph_from_text():
    payload = request.get_json() or {}
    segments = payload.get("segments") or []
    original_text = (payload.get("text") or "").strip()
    if not isinstance(segments, list) or len(segments) == 0:
        return jsonify({"status": "fail", "message": "segments must be a non-empty list"}), 400

    dep_graph = {}
    segment_node_map = {}
    prepared_segments = []
    for raw_seg in segments:
        if not isinstance(raw_seg, dict):
            continue
        seg_text = str(raw_seg.get("text") or "").strip()
        if not seg_text:
            continue
        seg_id = raw_seg.get("id") or f"seg-{uuid.uuid4().hex[:8]}"
        span_start = raw_seg.get("start")
        span_end = raw_seg.get("end")
        if not isinstance(span_start, (int, float)) or not isinstance(span_end, (int, float)) or span_end <= span_start:
            idx = original_text.find(seg_text)
            if idx != -1:
                span_start = idx
                span_end = idx + len(seg_text)
            else:
                span_start = len(original_text)
                span_end = span_start + len(seg_text)
        prepared_segments.append(
            {
                "id": seg_id,
                "text": seg_text,
                "label": raw_seg.get("label"),
                "start": int(span_start),
                "end": int(span_end),
                "reason": raw_seg.get("reason")
            }
        )

    prepared_segments.sort(key=lambda seg: (seg["start"], seg["end"]))
    for seg in prepared_segments:
        seg["paragraphIndex"] = _paragraph_index(original_text, seg.get("start"))

    preview_text = original_text[:200] if original_text else ""
    if not preview_text and prepared_segments:
        preview_text = prepared_segments[0]["text"][:200]

    root_key = f"root-{uuid.uuid4().hex[:6]}"
    dep_graph = {}
    dep_graph[root_key] = _create_dep_node(
        root_key,
        "root",
        preview_text or "Main argument",
        parent_key=None,
        label="main",
        metadata={"source": "text"}
    )
    root_initialized_from_main = False
    paragraph_primary_anchor = {}

    for seg in prepared_segments:
        para_idx = seg.get("paragraphIndex", 0)
        canonical_label = _canonical_label(seg.get("label"))

        if canonical_label == "main":
            if not root_initialized_from_main:
                root_initialized_from_main = True
                dep_graph[root_key]["prompt"] = seg["text"]
                dep_graph[root_key]["text"] = seg["text"]
                dep_graph[root_key].setdefault("metadata", {}).update(
                    {
                        "segmentId": seg["id"],
                        "start": seg["start"],
                        "end": seg["end"],
                        "sourceLabel": seg.get("label"),
                        "reason": seg.get("reason"),
                        "paragraphIndex": para_idx,
                    }
                )
                segment_node_map[seg["id"]] = root_key
                paragraph_primary_anchor.setdefault(para_idx, root_key)
                continue
            else:
                canonical_label = "key"

        node_type = LABEL_TO_NODE_TYPE.get(canonical_label, "elaboratedBy")
        primary_anchor = paragraph_primary_anchor.get(para_idx)

        if canonical_label == "key":
            parent_key = primary_anchor or root_key
        elif canonical_label in ("support", "discussion", "counter"):
            parent_key = primary_anchor or root_key
        else:
            parent_key = root_key

        if parent_key not in dep_graph:
            parent_key = root_key

        node_id = _generate_node_id()
        dep_graph[node_id] = _create_dep_node(
            node_id,
            node_type,
            seg["text"],
            parent_key=parent_key,
            label=canonical_label,
            metadata={
                "segmentId": seg["id"],
                "start": seg["start"],
                "end": seg["end"],
                "sourceLabel": seg.get("label"),
                "reason": seg.get("reason"),
                "paragraphIndex": para_idx,
            }
        )
        dep_graph[parent_key]["children"].append(node_id)
        segment_node_map[seg["id"]] = node_id

        if canonical_label == "key" and primary_anchor is None:
            paragraph_primary_anchor[para_idx] = node_id

    return jsonify({
        "depGraph": dep_graph,
        "rootKey": root_key,
        "segmentNodeMap": segment_node_map
    })


@app.route("/prompts", methods=["POST"])
def gpt_fetch_prompts():
    if request.method == "POST":
        response = request.get_json()
        keywords = response["keywords"]
        context = response["context"]

        prompts = []
        res = []

        print("[prompts] request: " + str(response))

        # test mode

        if test == True:
            res = []
            for key in keywords:
                res.append(
                    {"keyword": key, "prompt": "What is the relationship between " + key + " and " + context + "?"})
            return jsonify({"response": res})

        # dev mode
        for key in keywords:

            messages = [
                {"role": "system", "content": "You are a helpful writing assistant. You are given a pair of argument and perspective, you need to think of key discussion points from the perspective to support the given argument."},
                {"role": "user", "content": '''Please list key discussion points that are worth to include in order to support arguemnt: "Houston is a good city" from perspective of transportation'''},
                {"role": "assistant", "content": f'''
1. Public transportation system in Houston
2. Initiatives or plans to improve the public transportation infrastructure in Houston
3. Bicycle or walking paths that connect the different parts of the city
4. Convenience to get around Houston without a car
5. Public affordable transportation options
6. Transportation options that can help reduce traffic congestion in Houston'''},
                {"role": "user", "content": '''Please list key discussion points that are worth to include in order to support arguemnt: "Notre Dame is a great school to attend" from perspective of academic exllenence'''},
                {"role": "assistant", "content": f'''
1.High quality educational programs and curricula
2. Low student-to-faculty ratio
3. Research opportunities and resources
4. Extracurricular activities
5. Access to specialized facilities
6. Highly qualified and experienced faculty members'''},
                {"role": "user", "content": f'''Please list key discussion points that are worth to include in order to support arguemnt: "{context}" from perspective of {key}'''},
            ]

            response = chat_completion(
                model=model_type,
                messages=messages,
                temperature=tempature,
                max_tokens=max_tokens
            )
            print(
                f"DP response: {response.choices[0].message.content.strip()}")

            res = response.choices[0].message.content.strip().splitlines()
            for index, r in enumerate(res):
                if len(r) == 0:
                    continue
                if index == 0 and (not r[0].isdigit() or r[0] != "-"):
                    continue
                # print(f"Line: {r}")
                pattern = r"^\d{1,2}. ?(.*)|^- ?(.*)|(.*)"
                prompt = re.findall(pattern, r)[0]
                prompt = [p for p in prompt if len(p) > 0][0]
                if any(x in [":", "-"] for x in prompt):
                    prompt = prompt.split(":")[0]
                prompts.append({"keyword": key, "prompt": prompt})

            res = {
                "response": prompts
            }
        return jsonify(res)


@app.route("/rewrite", methods=["POST"])
def gpt_rewrite():
    if request.method == "POST":
        response = request.get_json()
        print("response: ", response)

        mode = response["mode"]
        curSent = response["curSent"]

        print("[rewrite] request: ", response)

        if test:
            return "This is a test mode response (Starting Sentence)"

        res = {}

        if mode == "alternative":

            prompt = response["basePrompt"]

            messages = [
                {"role": "system", "content": "You are a helpful writing assistant. You are trying to rephrase a sentence in a different way."},
                {"role": "user", "content": f"Rephrase the following sentence in a different way: {curSent}"}
            ]

            prompt = f"Rephrase the following sentence in a different way: {curSent}"
            print(f"[/rewrite] prompt: {prompt}")
            response = chat_completion(
                model=model_type,
                messages=messages,
                temperature=tempature,
                max_tokens=max_tokens,
                n=8
            )

            candidates = [response.choices[i].message.content.strip().replace("\n", "")
                          for i in range(min(8, len(response.choices)))]
            res["candidates"] = candidates

        if mode == "refine":

            furInstruction = response["furInstruction"]

            messages = [
                {"role": "system", "content": "You are a helpful writing assistant. You are trying to refine a sentence with user instruction."},
                {"role": "user", "content": f'''Rephrase the following sentence "{curSent}" with the instruction: "{furInstruction}"'''}
            ]

            response = chat_completion(
                model=model_type,
                messages=messages,
                temperature=tempature,
                max_tokens=max_tokens,
                n=8
            )

            candidates = [response.choices[i].message.content.strip().replace("\n", "")
                          for i in range(min(8, len(response.choices)))]
            res["candidates"] = candidates

        if mode == "fix":
            weaknesses = response["weaknesses"]
            messages = [
                {"role": "system", "content": "You are a helpful writing assistant. You are trying to fix the mentioned logical weaknesses in my argument."},
                {"role": "user",
                    "content": f'''I just made an argument: {curSent}. I know this argument has the following logical weaknesses: {"; ".join(weaknesses)}. Rewrite the argument to fix the logical weaknesses.'''''}
            ]

            response = chat_completion(
                model=model_type,
                messages=messages,
                temperature=tempature,
                max_tokens=max_tokens,
                n=8
            )

            candidates = [response.choices[i].message.content.strip().replace("\n", "")
                          for i in range(min(8, len(response.choices)))]

            candidates = [
                c.split(":")[1] if ":" in c else c for c in candidates]

            res["candidates"] = candidates

        print("fix res:", res["candidates"])

        return jsonify(res)


@app.route("/getWeakness", methods=["POST"])
def gpt_weakness_type():
    req = request.get_json()
    print(req)

    # test mode
    if test == True:
        return jsonify({"response": ["Quality of life", "Economy", "Population", "Education", "Location", "Safety", "Job opportunity"]})

    prompt = req["context"]

    elaborate_example = '''
Based on the argumentation theory, find logical weaknesses of the argument: "Houston is a good city to live in because it has convenient transportation"
1. Lack of evidence: The argument does not provide any evidence to support the claim that Houston has convenient transportation. This lack of evidence weakens the argument's credibility.
2. Ambiguity: The argument does not clearly define what is meant by "convenient transportation." Does it refer to public transportation, highways, or something else? The lack of clarity weakens the argument.
3. Overgeneralization: The argument assumes that one aspect of a city (transportation) is enough to make it a "good" place to live in. This overgeneralization ignores other important factors such as cost of living, crime rates, job opportunities, and climate.
4. Lack of comparison: The argument does not compare Houston's transportation system to other cities. Without a comparison, it is difficult to determine if Houston's transportation is indeed convenient, or if it is just average or below average.
5. False premise: The argument assumes that convenient transportation is the most important factor for determining whether a city is "good" to live in. However, this may not be true for everyone. Some people may prioritize other factors such as cultural events, education, or community services.
6. Hasty conclusion: The argument jumps to the conclusion that Houston is a "good" city to live in based on only one factor, without fully considering all other factors that contribute to overall quality of life in a city.

Based on the argumentation theory, find logical weaknesses of the argument: "Notre Dame is a great school to attend because it has outstanding faculty"
1. Hasty generalization: The argument jumps to the conclusion that Notre Dame is a great school to attend based on only one factor, outstanding faculty, without fully considering all other factors that contribute to a school being great.
2. False cause: The argument implies that Notre Dame's greatness as a school is solely due to its outstanding faculty, without considering other important factors that contribute to a school's overall quality, such as facilities, resources, and student life.
3. Lack of evidence: The argument does not provide any evidence to support the claim that Notre Dame has outstanding faculty, making the argument's credibility weaker.
4. Ambiguity: The argument does not clearly define what is meant by "outstanding faculty." Does it refer to faculty members' research, teaching abilities, or something else? The lack of clarity weakens the argument.
5. Overgeneralization: The argument assumes that one aspect of a school (faculty) is enough to make it a "great" school to attend. This overgeneralization ignores other important factors such as tuition, campus life, location, and student resources.
6. False dichotomy: The argument presents a false dichotomy by implying that a school is either great or not great based solely on the quality of its faculty. This ignores the fact that there can be schools with great faculty that are not considered great overall due to other factors.
7. Subjectivity: The argument's claim that Notre Dame is a great school to attend is subjective and depends on individual opinions and preferences. What one person considers a great school may not be the same for another person.
8. Lack of specificity: The argument does not provide specific information about what makes Notre Dame's faculty outstanding, such as their teaching skills, research experience, or expertise in certain fields. This lack of specificity weakens the argument's claim that Notre Dame has outstanding faculty.
        '''

#     evidence_example = '''
# Types of evidence for supporting: "South Bend is a great city to live in in terms of cost of living":
# 1. Cost of living index
# 2. Average rent prices
# 3. Cost of goods and services
# 4. Average salary
# 5. Testimonials
# 6. Job opportunities
#         '''

    messages = [
        {"role": "system", "content": "You are a helpful writing assistant. You are trying to find logical weaknesses of the argument."},
        {"role": "user", "content": f"Find logical weaknesses of the argument: Houston is a good city to live in because it has convenient transportation"},
        {"role": "assistant", "content": '''
1. Lack of evidence: The argument does not provide any evidence to support the claim that Houston has convenient transportation. This lack of evidence weakens the argument's credibility.
2. Ambiguity: The argument does not clearly define what is meant by "convenient transportation." Does it refer to public transportation, highways, or something else? The lack of clarity weakens the argument.
3. Overgeneralization: The argument assumes that one aspect of a city (transportation) is enough to make it a "good" place to live in. This overgeneralization ignores other important factors such as cost of living, crime rates, job opportunities, and climate.
4. Lack of comparison: The argument does not compare Houston's transportation system to other cities. Without a comparison, it is difficult to determine if Houston's transportation is indeed convenient, or if it is just average or below average.
5. False premise: The argument assumes that convenient transportation is the most important factor for determining whether a city is "good" to live in. However, this may not be true for everyone. Some people may prioritize other factors such as cultural events, education, or community services.
6. Hasty conclusion: The argument jumps to the conclusion that Houston is a "good" city to live in based on only one factor, without fully considering all other factors that contribute to overall quality of life in a city.'''},
        {"role": "user", "content": "Find logical weaknesses of the argument: Notre Dame is a great school to attend because it has outstanding faculty"},
        {"role": "assistant", "content": '''
1. Hasty generalization: The argument jumps to the conclusion that Notre Dame is a great school to attend based on only one factor, outstanding faculty, without fully considering all other factors that contribute to a school being great.
2. False cause: The argument implies that Notre Dame's greatness as a school is solely due to its outstanding faculty, without considering other important factors that contribute to a school's overall quality, such as facilities, resources, and student life.
3. Lack of evidence: The argument does not provide any evidence to support the claim that Notre Dame has outstanding faculty, making the argument's credibility weaker.
4. Ambiguity: The argument does not clearly define what is meant by "outstanding faculty." Does it refer to faculty members' research, teaching abilities, or something else? The lack of clarity weakens the argument.
5. Overgeneralization: The argument assumes that one aspect of a school (faculty) is enough to make it a "great" school to attend. This overgeneralization ignores other important factors such as tuition, campus life, location, and student resources.
6. False dichotomy: The argument presents a false dichotomy by implying that a school is either great or not great based solely on the quality of its faculty. This ignores the fact that there can be schools with great faculty that are not considered great overall due to other factors.
7. Subjectivity: The argument's claim that Notre Dame is a great school to attend is subjective and depends on individual opinions and preferences. What one person considers a great school may not be the same for another person.
8. Lack of specificity: The argument does not provide specific information about what makes Notre Dame's faculty outstanding, such as their teaching skills, research experience, or expertise in certain fields. This lack of specificity weakens the argument's claim that Notre Dame has outstanding faculty.'''},
        {"role": "user", "content": f"Find logical weaknesses of the argument: {prompt}"},
    ]

    prompt = elaborate_example + "\n\n" + \
        f'''Based on the argumentation theory, find logical weaknesses of the argument: "Notre Dame is a great school to attend because it has outstanding faculty"'''

    response = chat_completion(
        model=model_type,
        messages=messages,
        temperature=tempature,
        max_tokens=max_tokens
    )

    output = response.choices[0].message.content.strip().replace("\n\n", "\n")
    output = output.splitlines()

    resData = []

    pattern = r"^\d{1,2}. ?(.*)|^- ?(.*)|(.*)"
    for i in range(len(output)):
        if output[i][0].isdigit():
            matchedText = re.findall(pattern, output[i])[0]
            resData.append(matchedText[0])
        else:
            if ":" in output[i] and output[i][-1] != ":":
                resData.append(output[i].split(":")[1].strip())

    res = {"response": resData}
    return jsonify(res)


@app.route("/supportingArguments", methods=["POST"])
def gpt_supporting_argument():
    if request.method == "POST":
        response = request.get_json()
        context = response["context"]

        # test mode
        if test == True:
            return jsonify({"response": ["Quality of life", "Economy", "Population", "Education", "Location", "Safety", "Job opportunity"]})

        messages = [
            {"role": "system", "content": "You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to raise the supporting arguments or evidences for the given argument."},
            {"role": "user", "content": '''Please list kinds of supporting arguments or evidences that can increase the credibility of the argument: "The potential for computer scientists to create new technologies and applications that can change the world is immense. Computer science is a field that is constantly evolving, and its practitioners are tasked with finding new and innovative ways to solve problems and improve existing systems. From developing new software and applications to designing cutting-edge hardware, computer scientists have the ability to create products that can have a profound impact on society. For example, the rise of the internet and the rapid development of social media platforms have revolutionized the way people communicate and interact with one another. Similarly, advancements in artificial intelligence and machine learning have the potential to transform industries such as healthcare, transportation, and finance. In short, computer science is a field that offers unparalleled opportunities for innovation and has the potential to shape the future in profound ways."'''},
            {"role": "assistant", "content": '''
1. Statistics: Using statistical data to support the argument can improve its credibility. For instance, citing the percentage of computer scientists who have created technologies that have positively impacted society.
2. Expert opinion: Quoting respected experts or professionals in the field can lend credibility to the argument. For instance, referencing interviews with renowned computer scientists who have spoken about the potential of computer science to shape the future.
3. Historical examples: Citing historical examples of how computer science has influenced society can provide support for the argument. For example, referencing the development of the World Wide Web and how it has revolutionized the way people access and share information.
4. Case studies: Providing case studies of successful innovations in computer science can also bolster the argument. For example, discussing how machine learning algorithms have improved patient outcomes in the healthcare industry.
5. Research findings: Referring to recent research findings in computer science can add credibility to the argument. For example, citing studies that demonstrate how computer science is contributing to the advancement of various industries.
6. Personal experiences: Sharing personal experiences or anecdotes about the impact of computer science on society can help make the argument more relatable and compelling.
7. Comparisons: Making comparisons to other fields or technologies can also enhance the credibility of the argument. For example, comparing the potential impact of computer science to that of other technological breakthroughs like the invention of the printing press or the steam engine.
8. Real-world examples: Providing real-world examples of the impact of computer science on society can make the argument more tangible. For instance, discussing how social media has transformed the way people connect with each other or how self-driving cars are set to revolutionize the transportation industry.
9 Future projections: Discussing potential future developments in computer science and their potential impact on society can help bolster the argument. For example, speculating on the possibilities of a future where artificial intelligence is used to solve some of the world's most pressing problems.'''},
            {"role": "user", "content": f'''Please list kinds of supporting arguments or evidences that can increase the credibility of the argument: {context}"'''},
        ]

        response = chat_completion(
            model=model_type,
            messages=messages,
            temperature=tempature,
            max_tokens=max_tokens
        )

        res = response.choices[0].message.content.strip()
        res = res.strip().splitlines()
        return jsonify({"response": res})


@app.route("/counterArguments", methods=["POST"])
def gpt_counter_argument():
    if request.method == "POST":
        response = request.get_json()
        context = response["context"]
        keyword = response["keyword"]

        # test mode
        if test == True:
            return jsonify({"response": ["Quality of life", "Economy", "Population", "Education", "Location", "Safety", "Job opportunity"]})

        messages = [
            {"role": "system", "content": "You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to raise the counter arguments for the given statement."},
            {"role": "user", "content": '''Please list the counter arguments that can challenge the argument: "Houston is a good city because it has a convenient transportaion and afforable living cost from the perspective of transportation"'''},
            {"role": "assistant", "content": '''
1. Lack of Comprehensive Public Transportation System: While Houston has public transportation options such as buses and light rail, the public transportation system is not comprehensive, and many areas of the city may not be well-served by these options. This can limit accessibility to jobs and other important destinations for residents who rely on public transportation.
2. Inadequate Bike Infrastructure: Houston has a relatively low bike score, indicating that the city's bike infrastructure may not be adequate for residents who prefer to bike for transportation. This can limit mobility options for some residents, particularly those who may not have access to a car
3. High Traffic Congestion: Despite having convenient transportation options, Houston is known for its high traffic congestion, particularly during rush hour. This can cause significant delays for commuters, particularly those who rely on public transportation or who must travel long distances to reach their destinations.
4. Poor Air Quality: Traffic congestion and other factors can contribute to poor air quality in Houston, which can have negative health effects on residents. This can be a particular concern for vulnerable populations such as children, the elderly, and those with respiratory problems.
5. Limited Options for Alternative Transportation: While Houston has some options for alternative transportation, such as bike sharing and car sharing programs, these options may not be widely available or accessible to all residents.
6. Lack of Walkability: Many areas of Houston are designed primarily for cars, which can make it difficult for residents to walk to their destinations. This can limit opportunities for exercise and may contribute to obesity and other health problems.'''},
            {"role": "user", "content": f'''Please list the counter arguments that can challenge the argument: "{context}" from the perspective of "{keyword}. Directly list the counter arguments, do not include any prefix sentence."'''},
        ]

        response = chat_completion(
            model=model_type,
            messages=messages,
            temperature=tempature,
            max_tokens=max_tokens
        )

        res = response.choices[0].message.content.strip()
        res = res.strip().splitlines()

        res = [ r for r in res if len(r) > 0 and r[0].isdigit()]

        return jsonify({"response": res})


# depdentency graph data structure:
'''
DepGraph = {
    "FlowNodeKey1": {
        "type": "type of relation with the parent node",
        "prompt": "prompt of the node / content of the corresponding node in the flow graph",
        "children": ["FlowNodeKey2", "FlowNodeKey3", ...] // list of children nodes,
        "isImplemented": whether or not the corresponding text has been generated for this node
        "parent": key of the parent node,
        "text": concrete text generated for this node, only those implemented nodes have this field
    },
    "FlowNodeKey2": {
        ...
    }
}
'''


@app.route("/completion", methods=["POST"])
def gpt_completion():
    if request.method == "POST":
        response = request.get_json()
        prompt = response["prompt"]
        print("compltion prompt: ", prompt)
        # test mode
        if test == True:
            return jsonify({"response": "The answer is 42."})

        messages = [
            {"role": "system", "content": "You are a helpful writing assistant focusing on argumentative essay tutoring. You are trying to complete the given prompt."},
            {"role": "user", "content": f'''Please complete the following prompt: "{prompt}"'''},
        ]

        response = chat_completion(
            model=model_type,
            messages=messages,
            temperature=tempature,
            max_tokens=max_tokens
        )

        res = response.choices[0].message.content.strip()
        return jsonify({"completion": " "+res})

# generate text based on the given dependency graph


@app.route("/generateFromDepGraph", methods=["POST"])
def generateText():
    if request.method == "POST":
        response = request.get_json()
        depGraph = response["dependencyGraph"]
        # The flowNode key of the root of the dependency graph, which is usually a node that is already implemented
        rootKeys = response["rootKeys"]

        output = {}

        if len(rootKeys) == 0:
            output["error"] = "The root does not exist in the dependency graph"
            print("The root does not exist in the dependency graph")
            return jsonify(output)



        # generate text through BFS traversal
        visited = []
        queue = [root for root in rootKeys]

        print("dependency graph: ", depGraph)
        print("queue: ", queue)

        while queue:
            node = queue.pop(0)
            print("Current node: ", node)
            if node not in visited:
                if node not in depGraph:
                    raise Exception(
                        f"The node {node} does not exist in the dependency graph")
                # ensure required flags exist
                depGraph[node].setdefault("isImplemented", False)
                depGraph[node].setdefault("needsUpdate", True)
                depGraph[node].setdefault("children", [])
                visited.append(node)
                queue.extend(depGraph[node]["children"])
                print("visiting node: ", node)
                if not depGraph[node]["isImplemented"] or depGraph[node]["needsUpdate"]:
                    print("Unimplemented node: ", depGraph[node])
                    generation = None
                    # generate text for this node
                    prompt = depGraph[node]["prompt"]
                    parentKey = depGraph[node]["parent"]
                    if depGraph[node]["type"] != "root" and parentKey not in depGraph:
                        print("parent does not exist in graph")
                        output["error"] = "parent does not exist in graph"
                        output["depGraph"] = depGraph
                        return jsonify(output) 
                    parent = depGraph[parentKey] if depGraph[node]["type"] != "root" else None
                    # ASSUMPTION: the parent node is always implemented before its children
                    if depGraph[node]["type"] == "attackedBy":
                        # generate counter argument against the parent node

                        keywordNode = node
                        while (depGraph[keywordNode]["type"] != "featuredBy"):
                            keywordNode = depGraph[keywordNode]["parent"]

                        generation = implementCounterArgument(
                            depGraph[keywordNode]["prompt"], depGraph[node]["prompt"], parent["text"])
                    elif depGraph[node]["type"] == "elaboratedBy":
                        # generate elaboration of the parent node
                        generation = implementElaboration(
                            prompt, parent["text"])
                    elif depGraph[node]["type"] == "featuredBy":
                        # generate the starting sentence for the paragraph that this keyword is featured in
                        keyword = depGraph[node]["prompt"]
                        dps = [depGraph[dp_key]["prompt"]
                               for dp_key in depGraph[node]["children"]]
                        generation = generateStartingSentence(
                            keyword, dps, parent["text"])
                    elif depGraph[node]["type"] == "supportedBy":
                        # generate support for the parent node
                        generation = implementSupportingArgument(
                            prompt, parent["text"])
                    elif depGraph[node]["type"] == "root":
                        generation = generateTopicSentence(
                            depGraph[node]["prompt"], depGraph[node]["text"]
                        )

                    print(f"node: {node}, text: {generation}")
                    depGraph[node]["text"] = generation

        output["depGraph"] = depGraph
        print("generateFromDepGraph returned")
        return jsonify(output) 


@app.route("/generateFromSketch", methods=["POST"])
def get_generate_from_sketch():
    if request.method == "POST":
        response = request.get_json()
        globalContext = response["selectedPrompts"]
        keywords = response["keywords"]
        discussionPoints = response["discussionPoints"]
        depGraph = response["dependencyGraph"]

        print(f"depGraph: {depGraph}")

        output = {
            "keywords": keywords,
            "globalContext": globalContext,
            "discussionPoints": discussionPoints,
            "depGraph": depGraph,
            "startSents": {},
        }

        # test mode
        if test == True:
            generations = {}
            for k in keywords:
                if depGraph.get(k) is None or len(depGraph[k]) == 0:
                    continue
                for dp in depGraph[k]:
                    generations[dp["prompt"]
                                ] = "This is a test generation for " + dp["prompt"]
            output["generations"] = generations
            return jsonify(output)

        generations = {}

        for keyword in keywords:
            if depGraph.get(keyword) is None or len(depGraph[keyword]) == 0:
                continue
            startSent = generateStartingSentence(
                keyword, [d["prompt"] for d in depGraph[keyword]], globalContext)
            output["startSents"][keyword] = startSent
            for dp in depGraph[keyword]:
                gpt_prompt = f'''Please elaborate the argument "${globalContext}" from the perspective of ${keyword} by considering the following questions: ${dp["content"]}'''

                response = chat_completion(
                    model=model_type,
                    messages=[{"role": "user", "content": gpt_prompt}],
                    temperature=tempature,
                    max_tokens=max_tokens
                )
                generations[dp["prompt"]] = response.choices[0].message.content.strip()

        output["generations"] = generations
        return jsonify(output)


if __name__ == '__main__':
    app.run(debug=True, port=5000, host="127.0.0.1")
