import os
import time
import asyncio
import csv
import io
import re
import json
import base64
import zipfile
import xml.etree.ElementTree as ET
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta
from urllib.parse import quote as url_quote
from urllib import request as url_request
import psycopg2
from psycopg2.extras import RealDictCursor, Json
from fastapi import FastAPI, HTTPException, Header, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse, RedirectResponse
from pydantic import BaseModel
from typing import Optional, List
from fastapi.staticfiles import StaticFiles

# Auto-load local .env (from project root or backend/) for seamless Neon PostgreSQL testing
def _load_local_dotenv():
    base_dir = os.path.dirname(os.path.abspath(__file__))
    for env_path in (
        os.path.abspath(os.path.join(base_dir, "..", ".env")),
        os.path.join(base_dir, ".env"),
    ):
        if os.path.isfile(env_path):
            try:
                with open(env_path, "r", encoding="utf-8") as ef:
                    for raw_line in ef:
                        line = raw_line.strip()
                        if not line or line.startswith("#") or "=" not in line:
                            continue
                        k, v = line.split("=", 1)
                        k = k.strip()
                        v = v.strip().strip('"').strip("'")
                        if k and k not in os.environ:
                            os.environ[k] = v
            except OSError:
                pass


_load_local_dotenv()

COMPANY_NAME = (os.environ.get("COMPANY_NAME") or "Rabsen").strip()
PRODUCT_NAME = (os.environ.get("PRODUCT_NAME") or "ShikshaLite").strip()
NEON_PROJECT_NAME = (os.environ.get("NEON_PROJECT_NAME") or "shikshalite").strip()

app = FastAPI(title=f"{PRODUCT_NAME} by {COMPANY_NAME} API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

from urllib.parse import urlparse

DATABASE_URL = (os.environ.get("DATABASE_URL") or "").strip()
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]

DB_CONFIG = {
    "dbname": os.environ.get("DB_NAME", "shikshalite"),
    "user": os.environ.get("DB_USER", "shiksha"),
    "password": os.environ.get("DB_PASSWORD", "localpass"),
    "host": os.environ.get("DB_HOST", "localhost"),
    "port": os.environ.get("DB_PORT", "5432"),
}


def get_db_provider_label() -> str:
    if DATABASE_URL:
        host_l = (urlparse(DATABASE_URL).hostname or "").lower()
        if "neon.tech" in host_l:
            return f"Neon Serverless PostgreSQL ({COMPANY_NAME})"
        return f"Cloud PostgreSQL ({COMPANY_NAME})"
    return f"Local PostgreSQL ({COMPANY_NAME})"


def get_db_display_info():
    if DATABASE_URL:
        p = urlparse(DATABASE_URL)
        return (p.path.lstrip("/") or "neondb"), f"{p.hostname or 'cloud-db'}:{p.port or 5432}"
    return DB_CONFIG["dbname"], f"{DB_CONFIG['host']}:{DB_CONFIG['port']}"

DEFAULT_SUBJECTS = [
    ("English", 100),
    ("Mathematics", 100),
    ("Science", 100),
    ("Social Studies", 100),
    ("Kannada", 100),
    ("Hindi", 100),
]

DEFAULT_TESTS = [
    ("Unit Test 1", ""),
    ("Mid-Term Exam", ""),
]

# Starter school-defined fee structures (fully editable/deletable per school)
DEFAULT_FEE_STRUCTURES = {
    "GOVERNMENT": [
        ("ALL", "Tuition Fee (RTE Free)", 0, "MONTHLY", True),
        ("ALL", "Exam & Assessment Fee", 50, "TERM", True),
        ("ALL", "Sports & Activity Fund", 100, "ANNUAL", False),
        ("ALL", "Uniform / Notebook Kit", 250, "ANNUAL", False),
    ],
    "LOW_FEE_PRIVATE": [
        ("ALL", "Tuition Fee", 650, "MONTHLY", True),
        ("ALL", "Computer & Lab Fee", 150, "MONTHLY", True),
        ("ALL", "Examination Fee", 200, "TERM", True),
        ("ALL", "Transport / Bus Fee", 400, "MONTHLY", False),
    ],
}

ALLOWED_FEE_FREQUENCIES = ("MONTHLY", "QUARTERLY", "TERM", "ANNUAL", "ONE_TIME")



# ---------- Real-Time Cross-Device Sync Engine (SSE Pub/Sub + PostgreSQL Event Log) ----------

class RealtimeSyncBroker:
    """In-memory async SSE broker backed by PostgreSQL realtime_events for zero-latency cross-device sync."""

    def __init__(self):
        self._subscribers: dict[int, dict] = {}
        self._next_sub_id: int = 1
        self._latest_event_id: int = 0

    def subscribe(self, role: str, school_id: Optional[int]) -> tuple[int, asyncio.Queue]:
        sub_id = self._next_sub_id
        self._next_sub_id += 1
        q: asyncio.Queue = asyncio.Queue(maxsize=128)
        self._subscribers[sub_id] = {
            "queue": q,
            "role": (role or "").lower(),
            "school_id": school_id,
        }
        return sub_id, q

    def unsubscribe(self, sub_id: int):
        self._subscribers.pop(sub_id, None)

    @property
    def active_count(self) -> int:
        return len(self._subscribers)

    @property
    def latest_event_id(self) -> int:
        return self._latest_event_id

    def _classify_domain(self, path: str) -> str:
        p = path.lower()
        if "/ui-preferences" in p:
            return "ui_preferences"
        if "/permissions" in p:
            return "permissions"
        if "/schools" in p or "/admin/overview" in p:
            return "schools"
        if "/admin/users" in p or "/admin/details" in p:
            return "users"
        if "/management-details" in p:
            return "management"
        if "/teacher-schedules" in p:
            return "schedule"
        if "/teacher-reviews" in p:
            return "reviews"
        if "/teachers" in p:
            return "teachers"
        if "/leaves" in p:
            return "leaves"
        if "/attendance" in p:
            return "attendance"
        if "/report" in p or "/tests" in p or "/subjects" in p:
            return "reports"
        if "/diary" in p:
            return "diary"
        if "/notices" in p:
            return "notices"
        if "/fee" in p:
            return "fees"
        if "/certificates" in p:
            return "certificates"
        if "/ptm" in p:
            return "ptm"
        if "/calendar" in p:
            return "calendar"
        if "/whatsapp" in p:
            return "whatsapp"
        if "/parakh" in p or "/micro-logs" in p:
            return "hpc"
        if "/dpdp" in p:
            return "dpdp"
        if "/college" in p:
            return "college"
        if "/classes" in p:
            return "classes"
        if "/students" in p:
            return "students"
        return "general"

    def publish_sync_event(
        self,
        domain: str,
        method: str,
        path: str,
        school_id: Optional[int] = None,
        actor_role: str = "system",
    ) -> dict:
        event_id = self._latest_event_id + 1
        ts_iso = datetime.now().isoformat(timespec="seconds")
        try:
            conn = get_conn()
            cur = conn.cursor()
            try:
                cur.execute(
                    """
                    INSERT INTO realtime_events (school_id, domain, method, path, actor_role)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING id;
                    """,
                    (school_id, domain[:40], method[:10], path[:200], (actor_role or "system")[:20]),
                )
                row = cur.fetchone()
                if row and row.get("id"):
                    event_id = int(row["id"])
                if event_id % 100 == 0:
                    cur.execute("DELETE FROM realtime_events WHERE id < %s;", (event_id - 500,))
                conn.commit()
            finally:
                cur.close()
                conn.close()
        except Exception:
            pass

        self._latest_event_id = max(self._latest_event_id, event_id)
        payload = {
            "id": event_id,
            "domain": domain,
            "method": method,
            "path": path,
            "school_id": school_id,
            "actor_role": actor_role,
            "ts": ts_iso,
        }
        dead = []
        for sid, sub in list(self._subscribers.items()):
            if sub["role"] != "admin" and school_id is not None and sub["school_id"] is not None:
                if int(sub["school_id"]) != int(school_id):
                    continue
            try:
                sub["queue"].put_nowait(payload)
            except asyncio.QueueFull:
                try:
                    sub["queue"].get_nowait()
                    sub["queue"].put_nowait(payload)
                except Exception:
                    dead.append(sid)
        for sid in dead:
            self._subscribers.pop(sid, None)
        return payload


realtime_broker = RealtimeSyncBroker()


@app.middleware("http")
async def realtime_mutation_broadcast_middleware(request: Request, call_next):
    """Automatically push real-time SSE sync events on every successful /api/v1 mutation across all roles."""
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/static/") and not path.startswith("/static/vendor/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0" 
    if (
        request.method in ("POST", "PUT", "PATCH", "DELETE")
        and path.startswith("/api/v1/")
        and not path.startswith("/api/v1/auth/login")
        and not path.startswith("/api/v1/auth/logout")
        and not path.startswith("/api/v1/auth/forgot-password")
        and response.status_code < 400
    ):
        domain = realtime_broker._classify_domain(path)
        school_id: Optional[int] = None
        actor_role = "system"
        try:
            q_sid = request.query_params.get("school_id")
            if q_sid and q_sid.isdigit():
                school_id = int(q_sid)
            else:
                m_sid = re.search(r"/schools/(\d+)", path)
                if m_sid:
                    school_id = int(m_sid.group(1))
            auth_hdr = request.headers.get("authorization")
            if auth_hdr and auth_hdr.lower().startswith("bearer "):
                tok = auth_hdr[7:].strip()
                if tok:
                    conn = get_conn()
                    cur = conn.cursor()
                    try:
                        cur.execute(
                            "SELECT role, school_id FROM auth_sessions WHERE token = %s AND expires_at > CURRENT_TIMESTAMP LIMIT 1;",
                            (tok,),
                        )
                        srow = cur.fetchone()
                        if srow:
                            actor_role = str(srow.get("role") or "system").lower()
                            if school_id is None and srow.get("school_id") is not None:
                                school_id = int(srow["school_id"])
                    finally:
                        cur.close()
                        conn.close()
        except Exception:
            pass
        realtime_broker.publish_sync_event(
            domain=domain,
            method=request.method,
            path=path,
            school_id=school_id,
            actor_role=actor_role,
        )
    return response


def get_conn():
    if DATABASE_URL:
        dsn = DATABASE_URL
        if "sslmode=" not in dsn and "localhost" not in dsn and "127.0.0.1" not in dsn:
            dsn += ("&" if "?" in dsn else "?") + "sslmode=require"
        return psycopg2.connect(
            dsn,
            cursor_factory=RealDictCursor,
            connect_timeout=10,
            keepalives=1,
            keepalives_idle=30,
            keepalives_interval=10,
            keepalives_count=5,
        )
    return psycopg2.connect(**DB_CONFIG, cursor_factory=RealDictCursor)


# name, short name, UDISE, type, address, branch, domain_email
BUILTIN_SCHOOLS = [
    ("Govt. Higher Primary School, Indiranagar", "Govt. Higher Primary School", "29200104502",
     "GOVERNMENT", "Bengaluru North Block, Karnataka — 560038", "Indiranagar Branch", "office@ghps-indiranagar.shikshalite.in"),
    ("Vidya Jyoti Low-Fee Private School", "Vidya Jyoti LFP School", "29200108814",
     "LOW_FEE_PRIVATE", "KR Puram Cluster, Bengaluru, Karnataka — 560036", "KR Puram Branch", "office@vidyajyoti.shikshalite.in"),
]
DEFAULT_UDISE = BUILTIN_SCHOOLS[0][2]


def compute_grade(percentage: Optional[float]) -> str:
    """
    Grading scale:
      >= 90 : A+
      >= 80 : A
      >= 70 : B+
      >= 60 : B
      >= 50 : C+
      >= 40 : C
      <  40 : F  (39 and below)
    """
    if percentage is None:
        return "N/A"
    if percentage >= 90:
        return "A+"
    if percentage >= 80:
        return "A"
    if percentage >= 70:
        return "B+"
    if percentage >= 60:
        return "B"
    if percentage >= 50:
        return "C+"
    if percentage >= 40:
        return "C"
    return "F"


def normalize_attendance_status(raw: Optional[str]) -> str:
    """Normalize attendance status values to PRESENT, ABSENT, or HALF-DAY."""
    val = (raw or "").strip().upper()
    if val in ("HALF-DAY", "HALF_DAY", "HALF DAY", "LATE"):
        return "HALF-DAY"
    if val in ("PRESENT", "ABSENT"):
        return val
    raise HTTPException(
        status_code=400,
        detail="Invalid status. Allowed values: PRESENT, ABSENT, HALF-DAY",
    )


def validate_dob_ddmmyyyy(raw: Optional[str]) -> str:
    """Validate optional Date of Birth in strict DDMMYYYY format (e.g. 15082016)."""
    text = (raw or "").strip()
    if not text:
        return ""
    cleaned = re.sub(r"[\s/\-.]+", "", text)
    if not re.fullmatch(r"\d{8}", cleaned):
        raise HTTPException(
            status_code=400,
            detail="Date of birth must be in DDMMYYYY format (8 digits, e.g. 15082016)",
        )
    try:
        datetime.strptime(cleaned, "%d%m%Y")
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Date of birth is not a valid calendar date (use DDMMYYYY, e.g. 15082016)",
        )
    return cleaned


def validate_pincode(raw: Optional[str]) -> str:
    """Validate optional 6-digit Indian pincode."""
    text = re.sub(r"\s+", "", raw or "")
    if not text:
        return ""
    if not re.fullmatch(r"\d{6}", text):
        raise HTTPException(status_code=400, detail="Pincode must be exactly 6 digits")
    return text


def clean_text(raw: Optional[str], max_len: int) -> str:
    return " ".join((raw or "").split())[:max_len]


def clean_phone(raw: Optional[str]) -> str:
    phone = (raw or "").strip()
    if len(phone) > 15:
        raise HTTPException(status_code=400, detail="Phone number is too long (max 15 characters)")
    return phone


def default_school_id(cur):
    """School used when a request does not specify school_id (honors Main Admin default school)."""
    cur.execute("SELECT id FROM schools WHERE COALESCE(is_default, FALSE) = TRUE ORDER BY id ASC LIMIT 1;")
    row = cur.fetchone()
    if row:
        return row["id"]
    cur.execute("SELECT id FROM schools ORDER BY id ASC LIMIT 1;")
    row = cur.fetchone()
    return row["id"] if row else None


DEFAULT_PU_COHORTS = [
    (11, "PCMB-A", "1st PUC PCMB-A", "Science", "PCMB"),
    (11, "PCMC-A", "1st PUC PCMC-A", "Science", "PCMC"),
    (11, "CEBA-A", "1st PUC CEBA-A", "Commerce", "CEBA"),
    (11, "SEBA-A", "1st PUC SEBA-A", "Commerce", "SEBA"),
    (11, "HEPS-A", "1st PUC HEPS-A", "Arts", "HEPS"),
    (12, "PCMB-A", "2nd PUC PCMB-A", "Science", "PCMB"),
    (12, "PCMC-A", "2nd PUC PCMC-A", "Science", "PCMC"),
    (12, "CEBA-A", "2nd PUC CEBA-A", "Commerce", "CEBA"),
    (12, "SEBA-A", "2nd PUC SEBA-A", "Commerce", "SEBA"),
    (12, "HEPS-A", "2nd PUC HEPS-A", "Arts", "HEPS"),
]

DEFAULT_DEGREE_COHORTS = [
    (13, "B.Sc-PMCs-A", "B.Sc PMCs S1-A", "B.Sc", "PMCs (Physics, Maths, Computer Science)", 1),
    (15, "B.Sc-PMCs-A", "B.Sc PMCs S3-A", "B.Sc", "PMCs (Physics, Maths, Computer Science)", 3),
    (17, "B.Sc-PMCs-A", "B.Sc PMCs S5-A", "B.Sc", "PMCs (Physics, Maths, Computer Science)", 5),
    (13, "B.Com-A", "B.Com Sem-1 (A)", "B.Com", "General Commerce", 1),
    (15, "B.Com-A", "B.Com Sem-3 (A)", "B.Com", "General Commerce", 3),
    (17, "B.Com-A", "B.Com Sem-5 (A)", "B.Com", "General Commerce", 5),
    (13, "BCA-A", "BCA Sem-1 (A)", "BCA", "Core Computer Applications", 1),
    (15, "BCA-A", "BCA Sem-3 (A)", "BCA", "Core Computer Applications", 3),
    (17, "BCA-A", "BCA Sem-5 (A)", "BCA", "Core Computer Applications", 5),
    (13, "BBA-A", "BBA Sem-1 (A)", "BBA", "General Management", 1),
    (13, "B.A.-HEP-A", "B.A. HEP S1-A", "B.A.", "HEP (History, Economics, Political Science)", 1),
]


def _get_school_education_level(cur, school_id: int) -> str:
    cur.execute("SELECT education_level FROM schools WHERE id = %s;", (school_id,))
    row = cur.fetchone()
    el = str((row.get("education_level") if row else "") or "K10_SCHOOL").strip().upper()
    return el if el in ("K10_SCHOOL", "PU_COLLEGE", "DEGREE_COLLEGE", "COMPOSITE") else "K10_SCHOOL"


def _seed_k10_classes(cur, school_id: int):
    for g in range(1, 11):
        label = f"{g}-A"
        cur.execute(
            """
            INSERT INTO classes (school_id, grade_num, section, label, program_level, stream, combination, semester_no)
            VALUES (%s, %s, 'A', %s, 'SCHOOL', '', '', 0)
            ON CONFLICT DO NOTHING;
            """,
            (school_id, g, label),
        )
        seed_default_tests_and_subjects(cur, school_id, label)


def _seed_pu_classes(cur, school_id: int, subset_only: bool = False):
    rows = DEFAULT_PU_COHORTS[:3] + DEFAULT_PU_COHORTS[5:8] if subset_only else DEFAULT_PU_COHORTS
    for gnum, sec, label, stream, comb in rows:
        cur.execute(
            """
            INSERT INTO classes (school_id, grade_num, section, label, program_level, stream, combination, semester_no)
            VALUES (%s, %s, %s, %s, 'PU', %s, %s, 0)
            ON CONFLICT DO NOTHING;
            """,
            (school_id, gnum, sec, label, stream, comb),
        )
        _seed_college_subjects_and_exams(cur, school_id, label, "PU", stream, comb, 0, "Kannada", replace_existing=False)


def _seed_degree_classes(cur, school_id: int, subset_only: bool = False):
    rows = [DEFAULT_DEGREE_COHORTS[0], DEFAULT_DEGREE_COHORTS[3], DEFAULT_DEGREE_COHORTS[6]] if subset_only else DEFAULT_DEGREE_COHORTS
    for gnum, sec, label, stream, comb, sem_no in rows:
        cur.execute(
            """
            INSERT INTO classes (school_id, grade_num, section, label, program_level, stream, combination, semester_no)
            VALUES (%s, %s, %s, %s, 'DEGREE', %s, %s, %s)
            ON CONFLICT DO NOTHING;
            """,
            (school_id, gnum, sec, label, stream, comb, sem_no),
        )
        _seed_college_subjects_and_exams(cur, school_id, label, "DEGREE", stream, comb, sem_no, "", replace_existing=False)


def _prune_empty_mismatched_classes(cur, school_id: int, grade_condition_sql: str):
    """Remove mismatched default classes ONLY if they have zero enrolled students."""
    cur.execute(
        f"""
        SELECT c.id, c.label
        FROM classes c
        WHERE c.school_id = %s
          AND ({grade_condition_sql})
          AND NOT EXISTS (
              SELECT 1 FROM students s WHERE s.school_id = c.school_id AND s.grade = c.label
          );
        """,
        (school_id,),
    )
    to_remove = cur.fetchall()
    for r in to_remove:
        lbl = r["label"]
        cur.execute("DELETE FROM subjects WHERE school_id = %s AND grade = %s;", (school_id, lbl))
        cur.execute("DELETE FROM tests WHERE school_id = %s AND grade = %s;", (school_id, lbl))
        cur.execute("DELETE FROM whatsapp_groups WHERE school_id = %s AND grade = %s;", (school_id, lbl))
        cur.execute("DELETE FROM classes WHERE id = %s;", (r["id"],))


def sync_classes_for_education_level(cur, school_id: int, education_level: Optional[str] = None):
    """Ensure a campus's class/section structure automatically matches its institution type (K-10 / PU / Degree / Composite)."""
    el = (education_level or _get_school_education_level(cur, school_id)).strip().upper()
    if el == "PU_COLLEGE":
        _prune_empty_mismatched_classes(cur, school_id, "c.grade_num BETWEEN 1 AND 10 OR c.grade_num >= 13")
        cur.execute("SELECT COUNT(*) AS cnt FROM classes WHERE school_id = %s AND (grade_num IN (11, 12) OR UPPER(COALESCE(program_level,'')) = 'PU');", (school_id,))
        if (cur.fetchone()["cnt"] or 0) == 0:
            _seed_pu_classes(cur, school_id)
    elif el == "DEGREE_COLLEGE":
        _prune_empty_mismatched_classes(cur, school_id, "c.grade_num BETWEEN 1 AND 12")
        cur.execute("SELECT COUNT(*) AS cnt FROM classes WHERE school_id = %s AND (grade_num >= 13 OR UPPER(COALESCE(program_level,'')) = 'DEGREE');", (school_id,))
        if (cur.fetchone()["cnt"] or 0) == 0:
            _seed_degree_classes(cur, school_id)
    elif el == "COMPOSITE":
        cur.execute("SELECT COUNT(*) AS cnt FROM classes WHERE school_id = %s AND grade_num BETWEEN 1 AND 10;", (school_id,))
        if (cur.fetchone()["cnt"] or 0) == 0:
            _seed_k10_classes(cur, school_id)
        cur.execute("SELECT COUNT(*) AS cnt FROM classes WHERE school_id = %s AND grade_num IN (11, 12);", (school_id,))
        if (cur.fetchone()["cnt"] or 0) == 0:
            _seed_pu_classes(cur, school_id, subset_only=True)
        cur.execute("SELECT COUNT(*) AS cnt FROM classes WHERE school_id = %s AND grade_num >= 13;", (school_id,))
        if (cur.fetchone()["cnt"] or 0) == 0:
            _seed_degree_classes(cur, school_id, subset_only=True)
    else:
        _prune_empty_mismatched_classes(cur, school_id, "c.grade_num >= 11")
        cur.execute("SELECT COUNT(*) AS cnt FROM classes WHERE school_id = %s;", (school_id,))
        if (cur.fetchone()["cnt"] or 0) == 0:
            _seed_k10_classes(cur, school_id)


def seed_default_classes(cur, school_id: int, education_level: Optional[str] = None):
    """Seed appropriate starter classes/cohorts for K-10 School, PU College, Degree College, or Composite."""
    sync_classes_for_education_level(cur, school_id, education_level)


def seed_default_tests_and_subjects(cur, school_id: int, grade: str):
    """Seed default subjects and tests for a newly created class if none exist yet."""
    cur.execute(
        "SELECT COUNT(*) AS cnt FROM subjects WHERE school_id = %s AND grade = %s;",
        (school_id, grade),
    )
    if cur.fetchone()["cnt"] == 0:
        for sub_name, total in DEFAULT_SUBJECTS:
            cur.execute(
                """
                INSERT INTO subjects (school_id, grade, name, default_total_marks)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT DO NOTHING;
                """,
                (school_id, grade, sub_name, total),
            )

    cur.execute(
        "SELECT COUNT(*) AS cnt FROM tests WHERE school_id = %s AND grade = %s;",
        (school_id, grade),
    )
    if cur.fetchone()["cnt"] == 0:
        for test_name, test_date in DEFAULT_TESTS:
            cur.execute(
                """
                INSERT INTO tests (school_id, grade, name, test_date)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT DO NOTHING;
                """,
                (school_id, grade, test_name, test_date),
            )


DEFAULT_TEACHERS = [
    ("T-01", "Meenakshi Rao", "Mathematics", "4-A, 5-A, 6-A", "9845022101", "5-A", True, True, "8 Years", "M.Sc. Mathematics, B.Ed"),
    ("T-02", "Suresh Babu", "Science", "5-A, 6-A, 7-A", "9845022102", "6-A", True, True, "6 Years", "B.Sc. Physics, B.Ed"),
    ("T-03", "Kavitha Hegde", "English", "3-A, 4-A, 5-A", "9845022103", "4-A", True, True, "10 Years", "M.A. English, B.Ed"),
    ("T-04", "Raghavendra K", "Kannada & Social Studies", "5-A, 6-A, 8-A", "9845022104", "7-A", False, True, "5 Years", "B.A., B.Ed"),
]

ALLOWED_TEACHER_STATUSES = ("PRESENT", "HALF-DAY", "ABSENT", "LEAVE")


def normalize_teacher_status(raw: Optional[str]) -> str:
    val = (raw or "").strip().upper()
    if val in ("HALF-DAY", "HALF_DAY", "HALF DAY", "LATE"):
        return "HALF-DAY"
    if val in ("ON LEAVE", "ON_LEAVE", "LEAVE"):
        return "LEAVE"
    if val in ("PRESENT", "ABSENT"):
        return val
    raise HTTPException(
        status_code=400,
        detail="Invalid teacher status. Allowed values: PRESENT, HALF-DAY, ABSENT, LEAVE",
    )


def seed_default_teachers(cur, school_id: int):
    """Seed starter teachers for a school if none exist yet."""
    cur.execute("SELECT COUNT(*) AS cnt FROM teachers WHERE school_id = %s;", (school_id,))
    if cur.fetchone()["cnt"] == 0:
        for emp_code, full_name, subject, assigned_classes, phone, pcs, is_pri, is_sub, exp_y, edu in DEFAULT_TEACHERS:
            cur.execute(
                """
                INSERT INTO teachers (
                    school_id, emp_code, full_name, subject, assigned_classes, phone, status,
                    primary_class_section, is_primary_teacher, is_subject_teacher, experience_years, education
                )
                VALUES (%s, %s, %s, %s, %s, %s, 'PRESENT', %s, %s, %s, %s, %s)
                ON CONFLICT DO NOTHING;
                """,
                (school_id, emp_code, full_name, subject, assigned_classes, phone, pcs, is_pri, is_sub, exp_y, edu),
            )


def seed_default_management_members(cur, school_id: int, short_name: str = "School"):
    """Seed one starter Principal / Management record per school if none exist yet."""
    cur.execute("SELECT COUNT(*) AS cnt FROM management_members WHERE school_id = %s;", (school_id,))
    if cur.fetchone()["cnt"] == 0:
        cur.execute(
            """
            INSERT INTO management_members (
                school_id, emp_code, full_name, designation, email, phone, education, experience_years
            )
            VALUES (%s, 'M-01', %s, 'Principal', 'principal@school', '', 'M.Ed., M.A.', '12 Years');
            """,
            (school_id, f"Principal — {short_name}"[:120]),
        )


def normalize_fee_record(raw: Optional[dict]) -> Optional[dict]:
    """Ensure student fee JSONB always stores consistent totalFee, paidAmount, balanceDue, status, and payments."""
    if raw is None or not isinstance(raw, dict):
        return raw
    f = dict(raw)
    is_waiver = bool(f.get("rteWaiver") or str(f.get("status", "")).upper() == "RTE_WAIVER")
    if is_waiver:
        f["rteWaiver"] = True
        f["status"] = "RTE_WAIVER"
        f["totalFee"] = 0.0
        f["monthlyFee"] = 0.0
        f["paidAmount"] = 0.0
        f["balanceDue"] = 0.0
        return f

    items = f.get("items") if isinstance(f.get("items"), list) else []
    items_sum = round(sum(float(i.get("amount", 0) or 0) for i in items if isinstance(i, dict)), 2) if items else None

    raw_total = f.get("totalFee")
    if raw_total is None:
        raw_total = items_sum if items_sum is not None else f.get("monthlyFee", 0)
    total_fee = max(0.0, round(float(raw_total or 0), 2))

    raw_paid = f.get("paidAmount")
    if raw_paid is None:
        raw_paid = total_fee if str(f.get("status", "")).upper() == "PAID" else 0.0
    paid_amount = max(0.0, round(float(raw_paid or 0), 2))

    balance_due = max(0.0, round(total_fee - paid_amount, 2))
    raw_status = str(f.get("status", "")).upper()
    if paid_amount > 0 and balance_due > 0:
        status = "PARTIAL"
    elif (paid_amount > 0 and balance_due == 0) or (total_fee == 0 and raw_status == "PAID"):
        status = "PAID"
    else:
        status = "PENDING"

    f["rteWaiver"] = False
    f["totalFee"] = total_fee
    f["monthlyFee"] = total_fee
    f["paidAmount"] = paid_amount
    f["balanceDue"] = balance_due
    f["status"] = status
    if not isinstance(f.get("payments"), list):
        f["payments"] = []
    if not isinstance(f.get("selectedItemIds"), list):
        f["selectedItemIds"] = [i.get("id") for i in items if isinstance(i, dict) and i.get("id") is not None]
    return f


ALLOWED_CALENDAR_TYPES = ("EXAM", "EVENT", "HOLIDAY", "PTM", "ASSIGNMENT", "SPORTS", "OTHER")

CALENDAR_TYPE_EMOJI = {
    "EXAM": "📝",
    "EVENT": "🎉",
    "HOLIDAY": "🏖️",
    "PTM": "🗓️",
    "ASSIGNMENT": "📓",
    "SPORTS": "🏆",
    "OTHER": "📌",
}


def teacher_matches_grade(assigned_classes: Optional[str], grade: str) -> bool:
    """Return True if teacher teaches this class (or if grade is ALL or teacher has no specific filter)."""
    g = (grade or "ALL").strip().upper()
    if g == "ALL":
        return True
    raw = (assigned_classes or "").strip()
    if not raw:
        return True
    tokens = [tok.strip().upper() for tok in re.split(r"[,;/]+", raw) if tok.strip()]
    if "ALL" in tokens or g in tokens:
        return True
    base_num = g.split("-")[0]
    return base_num in tokens


def collect_group_members(cur, school_id: int, grade: str = "ALL") -> dict:
    """Collect live teachers and students/parents for a school/class WhatsApp group."""
    clean_grade = "ALL" if not grade or grade.strip().upper() == "ALL" else grade.strip()

    cur.execute("SELECT * FROM teachers WHERE school_id = %s ORDER BY emp_code ASC, id ASC;", (school_id,))
    all_teachers = cur.fetchall()
    matched_teachers = [t for t in all_teachers if teacher_matches_grade(t.get("assigned_classes"), clean_grade)]

    if clean_grade == "ALL":
        cur.execute(
            "SELECT * FROM students WHERE school_id = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY grade ASC, roll_no ASC;",
            (school_id,),
        )
    else:
        cur.execute(
            "SELECT * FROM students WHERE school_id = %s AND grade = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY roll_no ASC;",
            (school_id, clean_grade),
        )
    student_rows = [sanitize_student_row(r) for r in cur.fetchall()]

    members = []
    seen_phones = set()

    for t in matched_teachers:
        wa_ph = normalize_wa_phone(t.get("phone"))
        members.append({
            "member_type": "TEACHER",
            "entity_id": t["id"],
            "name": t["full_name"],
            "subtitle": f"{t.get('emp_code') or 'Staff'} • {t.get('subject') or 'Faculty'}",
            "grade": t.get("assigned_classes") or clean_grade,
            "phone": t.get("phone") or "",
            "wa_phone": wa_ph,
            "whatsapp_consent": True,
        })
        if wa_ph:
            seen_phones.add(wa_ph)

    for s in student_rows:
        consent_wa = bool((s.get("dpdp_consent") or {}).get("whatsapp", True))
        ac = s.get("alert_contacts") or {"recipients": []}
        recs = ac.get("recipients") or []
        if recs:
            for r in recs:
                wa_ph = r.get("wa_phone") or ""
                members.append({
                    "member_type": "STUDENT",
                    "entity_id": s["id"],
                    "student_name": s["full_name"],
                    "roll_no": s["roll_no"],
                    "name": f"{s['full_name']} ({r.get('label') or 'Parent'}: {r.get('name') or ''})",
                    "subtitle": f"Roll #{s['roll_no']} • Class {s['grade']}",
                    "grade": s["grade"],
                    "phone": r.get("phone") or "",
                    "wa_phone": wa_ph if consent_wa else "",
                    "whatsapp_consent": consent_wa,
                })
                if consent_wa and wa_ph:
                    seen_phones.add(wa_ph)
        else:
            members.append({
                "member_type": "STUDENT",
                "entity_id": s["id"],
                "student_name": s["full_name"],
                "roll_no": s["roll_no"],
                "name": s["full_name"],
                "subtitle": f"Roll #{s['roll_no']} • Class {s['grade']} (No contact phone yet)",
                "grade": s["grade"],
                "phone": "",
                "wa_phone": "",
                "whatsapp_consent": consent_wa,
            })

    return {
        "teacher_count": len(matched_teachers),
        "student_count": len(student_rows),
        "member_count": len(members),
        "wa_reachable_count": len(seen_phones),
        "members": members,
    }


def ensure_and_sync_whatsapp_group(cur, school_id: int, grade: str = "5-A") -> dict:
    """Auto-create or resync the WhatsApp group for (school_id, grade) once teachers & students exist."""
    clean_grade = "ALL" if not grade or grade.strip().upper() == "ALL" else grade.strip()
    cur.execute("SELECT id, short_name, name FROM schools WHERE id = %s;", (school_id,))
    sc = cur.fetchone()
    school_short = (sc["short_name"] if sc else "School") or "School"
    default_name = (
        f"{school_short} — All Classes (Students & Teachers)"
        if clean_grade == "ALL"
        else f"{school_short} — Class {clean_grade} (Students & Teachers)"
    )[:160]

    roster = collect_group_members(cur, school_id, clean_grade)
    now_iso = datetime.now().strftime("%Y-%m-%d %H:%M")

    cur.execute(
        """
        INSERT INTO whatsapp_groups (school_id, grade, group_name, teacher_count, student_count, last_synced_at)
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (school_id, grade)
        DO UPDATE SET
            teacher_count = EXCLUDED.teacher_count,
            student_count = EXCLUDED.student_count,
            last_synced_at = EXCLUDED.last_synced_at
        RETURNING *;
        """,
        (school_id, clean_grade, default_name, roster["teacher_count"], roster["student_count"], now_iso),
    )
    row = dict(cur.fetchone())
    row.update(roster)
    return row


def build_event_reminder_message(school_name: str, ev: dict) -> str:
    etype = str(ev.get("event_type") or "EVENT").upper()
    emoji = CALENDAR_TYPE_EMOJI.get(etype, "📌")
    scope = "All Classes" if str(ev.get("grade") or "ALL").upper() == "ALL" else f"Class {ev.get('grade')}"
    time_part = ""
    if ev.get("event_time"):
        time_part = f" at {ev['event_time']}" + (f"–{ev['end_time']}" if ev.get("end_time") else "")
    venue_part = f"\n📍 Venue: {ev['venue']}" if ev.get("venue") else ""
    desc_part = f"\n📝 Details: {ev['description']}" if ev.get("description") else ""
    return (
        f"{emoji} *Reminder from {school_name}*\n"
        f"*{etype}: {ev.get('title', '')}*\n"
        f"🏫 {scope}\n"
        f"📅 Date: {ev.get('event_date', '')}{time_part}"
        f"{venue_part}{desc_part}\n"
        f"— Sent via ShikshaLite Calendar"
    )


def seed_default_calendar_events(cur, school_id: int):
    """Seed starter academic calendar events/exams for a school if none exist yet."""
    cur.execute("SELECT COUNT(*) AS cnt FROM calendar_events WHERE school_id = %s;", (school_id,))
    if cur.fetchone()["cnt"] == 0:
        today = datetime.now().date()
        starter = [
            ("5-A", "EXAM", "Unit Test 2 — Mathematics & Science", "Bring geometry box and blue/black pens. Syllabus: Chapters 4 & 5.", (today + timedelta(days=3)).isoformat(), "09:30", "11:00", "Room 5-A", 1),
            ("ALL", "EVENT", "Annual Science & Art Exhibition", "Parents and students are invited to visit student project stalls.", (today + timedelta(days=7)).isoformat(), "10:00", "14:00", "School Auditorium", 2),
            ("ALL", "PTM", "Monthly Parent-Teacher Meeting", "Review progress cards, attendance, and upcoming exam timetable.", (today + timedelta(days=12)).isoformat(), "10:00", "13:00", "Respective Classrooms", 1),
        ]
        for grade, etype, title, desc, edate, etime, endtime, venue, remind_days in starter:
            grp = ensure_and_sync_whatsapp_group(cur, school_id, grade)
            cur.execute(
                """
                INSERT INTO calendar_events (
                    school_id, grade, event_type, title, description, event_date, event_time, end_time,
                    venue, remind_days_before, whatsapp_group_id, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'School Management');
                """,
                (school_id, grade, etype, title, desc, edate, etime, endtime, venue, remind_days, grp["id"]),
            )


def dispatch_calendar_event_reminder(cur, ev: dict, custom_message: Optional[str] = None, actor: str = "School Management") -> dict:
    """Log and prepare/send a WhatsApp Group reminder for a calendar event."""
    cur.execute("SELECT name, short_name FROM schools WHERE id = %s;", (ev["school_id"],))
    sc = cur.fetchone()
    school_name = (sc["short_name"] if sc else "School") or "School"
    grp = ensure_and_sync_whatsapp_group(cur, ev["school_id"], ev.get("grade") or "ALL")
    msg = (custom_message or "").strip() or build_event_reminder_message(school_name, ev)

    # Build individual wa.me links for every reachable member (teachers + students/parents with DPDP consent)
    member_links = []
    seen = set()
    for m in grp["members"]:
        ph = m.get("wa_phone") or ""
        if ph and ph not in seen:
            seen.add(ph)
            member_links.append({
                "member_type": m["member_type"],
                "name": m["name"],
                "phone": m["phone"],
                "wa_phone": ph,
                "wa_url": f"https://wa.me/{ph}?text={url_quote(msg)}",
            })

    # Optional automated webhook dispatch (for WhatsApp Cloud API / WATI / Interakt / Baileys bridge)
    webhook_status = "MANUAL_READY"
    webhook_url = (grp.get("webhook_url") or "").strip()
    if webhook_url.startswith("http://") or webhook_url.startswith("https://"):
        try:
            body_bytes = json.dumps({
                "event_id": ev["id"],
                "group_id": grp["id"],
                "group_name": grp["group_name"],
                "grade": ev.get("grade") or "ALL",
                "message": msg,
                "recipients": [m["wa_phone"] for m in member_links],
            }).encode("utf-8")
            req = url_request.Request(webhook_url, data=body_bytes, headers={"Content-Type": "application/json"}, method="POST")
            with url_request.urlopen(req, timeout=3) as resp:
                webhook_status = f"WEBHOOK_SENT_{resp.status}"
        except Exception as exc:
            webhook_status = f"WEBHOOK_QUEUED ({str(exc)[:60]})"

    now_iso = datetime.now().strftime("%Y-%m-%d %H:%M")
    cur.execute(
        """
        INSERT INTO calendar_reminders (
            school_id, event_id, whatsapp_group_id, grade, message_text,
            recipient_count, delivery_status, sent_by, sent_at
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING *;
        """,
        (ev["school_id"], ev["id"], grp["id"], ev.get("grade") or "ALL", msg, len(member_links), webhook_status, actor, now_iso),
    )
    rem_row = dict(cur.fetchone())

    cur.execute(
        """
        UPDATE calendar_events
        SET reminder_sent_at = %s,
            reminder_count = COALESCE(reminder_count, 0) + 1,
            whatsapp_group_id = %s
        WHERE id = %s
        RETURNING *;
        """,
        (now_iso, grp["id"], ev["id"]),
    )
    updated_ev = dict(cur.fetchone())

    return {
        "dispatched": True,
        "event": updated_ev,
        "reminder": rem_row,
        "group": {
            "id": grp["id"],
            "group_name": grp["group_name"],
            "grade": grp["grade"],
            "invite_link": grp.get("invite_link") or "",
            "teacher_count": grp["teacher_count"],
            "student_count": grp["student_count"],
            "wa_reachable_count": len(member_links),
        },
        "message_text": msg,
        "whatsapp_share_url": f"https://wa.me/?text={url_quote(msg)}",
        "member_dispatch_links": member_links,
        "delivery_status": webhook_status,
    }


def seed_default_fee_structure(cur, school_id: int, school_type: str = "GOVERNMENT"):
    """Seed starter fee structure items for a school if none exist yet."""
    cur.execute("SELECT COUNT(*) AS cnt FROM fee_structures WHERE school_id = %s;", (school_id,))
    if cur.fetchone()["cnt"] == 0:
        stype = (school_type or "GOVERNMENT").strip().upper()
        defaults = DEFAULT_FEE_STRUCTURES.get(stype, DEFAULT_FEE_STRUCTURES["GOVERNMENT"])
        for grade_scope, name, amount, freq, mandatory in defaults:
            cur.execute(
                """
                INSERT INTO fee_structures (school_id, grade, name, amount, frequency, mandatory)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT DO NOTHING;
                """,
                (school_id, grade_scope, name, amount, freq, mandatory),
            )


def fields_set(model):
    """Only the fields the client actually sent (works with pydantic v1 and v2)."""
    if hasattr(model, "model_dump"):
        return model.model_dump(exclude_unset=True)
    return model.dict(exclude_unset=True)


STUDENT_DETAIL_TEXT_FIELDS = (
    "student_phone",
    "email",
    "parent_email",
    "admission_date",
    "dob",
    "address_line1",
    "address_line2",
    "city",
    "state",
    "pincode",
    "father_name",
    "father_phone",
    "father_occupation",
    "mother_name",
    "mother_phone",
    "mother_occupation",
    "guardian_name",
    "guardian_relation",
    "guardian_phone",
    "commute_mode",
    "commute_details",
)


def normalize_wa_phone(raw: Optional[str]) -> str:
    """Extract digits and prefix India country code (91) for 10-digit numbers."""
    digits = re.sub(r"\D+", "", raw or "")
    if len(digits) == 10:
        return "91" + digits
    if 11 <= len(digits) <= 15:
        return digits
    return ""


def build_alert_contacts(student_dict: dict) -> dict:
    """
    Map WhatsApp alert recipients from Student Details:
      - If Father and/or Mother phone numbers are listed -> target both parents (deduplicated if same number).
      - Else if Guardian phone number is listed -> target Guardian.
      - Else fallback to legacy parent_phone if present.
      - Also exposes optional guardian contact if listed alongside parents.
    """
    father_wa = normalize_wa_phone(student_dict.get("father_phone"))
    mother_wa = normalize_wa_phone(student_dict.get("mother_phone"))
    guardian_wa = normalize_wa_phone(student_dict.get("guardian_phone"))
    legacy_wa = normalize_wa_phone(student_dict.get("parent_phone"))

    father_name = (student_dict.get("father_name") or "").strip()
    mother_name = (student_dict.get("mother_name") or "").strip()
    guardian_name = (student_dict.get("guardian_name") or "").strip()
    guardian_rel = (student_dict.get("guardian_relation") or "").strip()
    legacy_name = (student_dict.get("parent_name") or "").strip()

    recipients = []
    guardian_contact = None
    if guardian_wa:
        guardian_contact = {
            "role": "GUARDIAN",
            "label": f"Guardian ({guardian_rel})" if guardian_rel else "Guardian",
            "name": guardian_name or "Guardian",
            "relation": guardian_rel,
            "phone": (student_dict.get("guardian_phone") or "").strip(),
            "wa_phone": guardian_wa,
        }

    if father_wa or mother_wa:
        if father_wa and mother_wa and father_wa == mother_wa:
            combined = " & ".join([n for n in (father_name, mother_name) if n]) or "Father & Mother"
            recipients.append({
                "role": "BOTH_PARENTS",
                "label": "Father & Mother",
                "name": combined,
                "phone": (student_dict.get("father_phone") or "").strip(),
                "wa_phone": father_wa,
            })
            target_type = "BOTH_PARENTS"
        else:
            if father_wa:
                recipients.append({
                    "role": "FATHER",
                    "label": "Father",
                    "name": father_name or "Father",
                    "phone": (student_dict.get("father_phone") or "").strip(),
                    "wa_phone": father_wa,
                })
            if mother_wa:
                recipients.append({
                    "role": "MOTHER",
                    "label": "Mother",
                    "name": mother_name or "Mother",
                    "phone": (student_dict.get("mother_phone") or "").strip(),
                    "wa_phone": mother_wa,
                })
            target_type = "BOTH_PARENTS" if len(recipients) == 2 else "PARENT"
        return {
            "target_type": target_type,
            "recipients": recipients,
            "guardian_fallback": guardian_contact,
        }

    if guardian_contact:
        return {
            "target_type": "GUARDIAN",
            "recipients": [guardian_contact],
            "guardian_fallback": None,
        }

    if legacy_wa:
        return {
            "target_type": "PARENT",
            "recipients": [{
                "role": "PARENT",
                "label": "Parent / Guardian",
                "name": legacy_name or "Parent / Guardian",
                "phone": (student_dict.get("parent_phone") or "").strip(),
                "wa_phone": legacy_wa,
            }],
            "guardian_fallback": None,
        }

    student_wa = normalize_wa_phone(student_dict.get("student_phone"))
    if student_wa:
        return {
            "target_type": "STUDENT",
            "recipients": [{
                "role": "STUDENT",
                "label": "Student",
                "name": (student_dict.get("full_name") or "Student").strip(),
                "phone": (student_dict.get("student_phone") or "").strip(),
                "wa_phone": student_wa,
            }],
            "guardian_fallback": None,
        }

    return {
        "target_type": "NONE",
        "recipients": [],
        "guardian_fallback": None,
    }


DEFAULT_ROLE_PERMISSIONS = {
    "teacher": {
        "sections": {
            "details": "edit",
            "attendance": "edit",
            "reports": "edit",
            "diary": "edit",
            "notices": "edit",
            "analytics": "view",
            "hpc": "edit",
            "fees": "view",
            "certs": "none",
            "ptm": "edit",
            "calendar": "view",
            "leaves": "edit",
            "schedule": "view",
            "college": "edit",
        },
        "details_fields": {
            "basic_birth": True,
            "address": True,
            "parents": True,
            "contacts": True,
            "guardian": True,
            "commute": True,
            "dpdp": False,
        },
        "features": {
            "show_raw_marks": True,
            "manage_classes": False,
            "manage_tests_subjects": True,
            "export_udise": False,
            "whatsapp_alerts": True,
            "delete_students": False,
        },
    },
    "student": {
        "sections": {
            "details": "view",
            "attendance": "none",
            "reports": "view",
            "diary": "view",
            "notices": "view",
            "analytics": "view",
            "hpc": "view",
            "fees": "view",
            "certs": "none",
            "ptm": "view",
            "calendar": "view",
            "leaves": "edit",
            "schedule": "none",
            "college": "view",
        },
        "details_fields": {
            "basic_birth": True,
            "address": True,
            "parents": True,
            "contacts": True,
            "guardian": True,
            "commute": True,
            "dpdp": False,
        },
        "features": {
            "show_raw_marks": False,
            "manage_classes": False,
            "manage_tests_subjects": False,
            "export_udise": False,
            "whatsapp_alerts": False,
            "delete_students": False,
        },
    },
}

ALLOWED_ACCESS_LEVELS = ("none", "view", "edit")


def normalize_role_permissions(raw: Optional[dict]) -> dict:
    """Return complete, sanitized role_permissions for both teacher and student views."""
    src = raw if isinstance(raw, dict) else {}
    out = {}
    for role in ("teacher", "student"):
        defaults = DEFAULT_ROLE_PERMISSIONS[role]
        role_src = src.get(role) if isinstance(src.get(role), dict) else {}
        sec_src = role_src.get("sections") if isinstance(role_src.get("sections"), dict) else {}
        fld_src = role_src.get("details_fields") if isinstance(role_src.get("details_fields"), dict) else {}
        feat_src = role_src.get("features") if isinstance(role_src.get("features"), dict) else {}

        sections = {}
        for k, dv in defaults["sections"].items():
            val = str(sec_src.get(k, dv)).strip().lower()
            resolved = val if val in ALLOWED_ACCESS_LEVELS else dv
            # Students can only read the calendar (never edit)
            if role == "student" and k == "calendar" and resolved == "edit":
                resolved = "view"
            sections[k] = resolved

        details_fields = {k: bool(fld_src.get(k, dv)) for k, dv in defaults["details_fields"].items()}
        details_fields["dpdp"] = False
        features = {k: bool(feat_src.get(k, dv)) for k, dv in defaults["features"].items()}
        features["export_udise"] = False
        out[role] = {
            "sections": sections,
            "details_fields": details_fields,
            "features": features,
        }
    return out



ALLOWED_EDUCATION_LEVELS = ("K10_SCHOOL", "PU_COLLEGE", "DEGREE_COLLEGE", "COMPOSITE")

_PU_NAME_RE = re.compile(
    r"\b(pu\s*college|p\.u\.?\s*college|puc|pre[- ]?university|junior\s*college|independent\s*pu)\b",
    re.IGNORECASE,
)
_DEGREE_NAME_RE = re.compile(
    r"\b(degree\s*college|first\s*grade\s*college|fgc|arts\s*(?:&|and)\s*science\s*college|"
    r"commerce\s*college|science\s*college|engineering\s*college|institute\s*of\s*technology|"
    r"polytechnic|university|ug\s*college|pg\s*college|b\.?sc|b\.?com|bca|bba|b\.?tech)\b",
    re.IGNORECASE,
)
_COMPOSITE_NAME_RE = re.compile(
    r"\b(pu\s*(?:&|and)\s*degree|puc\s*(?:&|and)\s*degree|composite\s*(?:pu|college|campus)|"
    r"school\s*(?:&|and)\s*(?:pu|college))\b",
    re.IGNORECASE,
)


def infer_education_level(
    name: str = "",
    short_name: str = "",
    explicit_level: Optional[str] = None,
    feature_access: Optional[dict] = None,
    allow_explicit_k10: bool = False,
) -> str:
    """
    Automatically distinguish K-10 School, PU College, Degree College, and Composite Campus
    for both existing and newly added institutions.
    """
    exp = str(explicit_level or "").strip().upper()
    if exp in ("PU_COLLEGE", "DEGREE_COLLEGE", "COMPOSITE"):
        return exp

    mods = (feature_access.get("modules") if isinstance(feature_access, dict) else None) or {}
    has_pu_flag = bool(mods.get("pu_college"))
    has_deg_flag = bool(mods.get("degree_college"))

    if has_pu_flag and has_deg_flag:
        return "COMPOSITE"
    if has_pu_flag:
        return "PU_COLLEGE"
    if has_deg_flag:
        return "DEGREE_COLLEGE"

    if allow_explicit_k10 and exp == "K10_SCHOOL":
        return "K10_SCHOOL"

    combined = f"{name or ''} {short_name or ''}".strip()
    if _COMPOSITE_NAME_RE.search(combined):
        return "COMPOSITE"
    has_pu_name = bool(_PU_NAME_RE.search(combined))
    has_deg_name = bool(_DEGREE_NAME_RE.search(combined))
    if has_pu_name and has_deg_name:
        return "COMPOSITE"
    if has_pu_name:
        return "PU_COLLEGE"
    if has_deg_name:
        return "DEGREE_COLLEGE"
    return "K10_SCHOOL"


def get_institution_faculty_labels(education_level: str) -> dict:
    el = str(education_level or "K10_SCHOOL").strip().upper()
    if el in ("PU_COLLEGE", "DEGREE_COLLEGE"):
        return {
            "is_college": True,
            "faculty_label": "Lecturer/Professor",
            "faculty_plural": "Lecturers/Professors",
            "faculty_details_title": "Lecturer/Professor Details",
        }
    if el == "COMPOSITE":
        return {
            "is_college": True,
            "faculty_label": "Teacher / Lecturer",
            "faculty_plural": "Teachers / Lecturers",
            "faculty_details_title": "Teacher & Lecturer Details",
        }
    return {
        "is_college": False,
        "faculty_label": "Teacher",
        "faculty_plural": "Teachers",
        "faculty_details_title": "Teacher Details",
    }


COLLEGE_FEATURE_KEYS = ("pu_college", "degree_college", "college_academics", "college_compliance")


def compute_ugc_grade_point(percentage: Optional[float]) -> tuple[str, float]:
    """UGC 10-point CBCS grading scale for Degree colleges (and higher-ed transcripts)."""
    if percentage is None:
        return "N/A", 0.0
    p = float(percentage)
    if p >= 90:
        return "O", 10.0
    if p >= 80:
        return "A+", 9.0
    if p >= 70:
        return "A", 8.0
    if p >= 60:
        return "B+", 7.0
    if p >= 55:
        return "B", 6.0
    if p >= 50:
        return "C", 5.0
    if p >= 40:
        return "P", 4.0
    return "F", 0.0


def compute_pu_class_standing(percentage: Optional[float]) -> str:
    if percentage is None:
        return "Pending"
    p = float(percentage)
    if p >= 85:
        return "Distinction"
    if p >= 60:
        return "First Class"
    if p >= 50:
        return "Second Class"
    if p >= 35:
        return "Pass Class"
    return "Needs Improvement"


# Comprehensive Indian PU (1st & 2nd PUC) and Degree College (UG CBCS Sem 1-8) Stream & Subject Catalog
# Subject tuple: (code, name, subject_type, total_marks, internal_max, external_max, credits)
PU_STREAMS_CATALOG = {
    "Science": {
        "label": "Science Stream (PUC)",
        "combinations": {
            "PCMB": {
                "title": "PCMB (Physics, Chemistry, Mathematics, Biology)",
                "prep_tracks": ["NEET", "KCET", "JEE", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Sanskrit)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("PHY-PU", "Physics (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                    ("CHE-PU", "Chemistry (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                    ("MAT-PU", "Mathematics", "CORE", 100, 20, 80, 5.0),
                    ("BIO-PU", "Biology (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                ],
            },
            "PCMC": {
                "title": "PCMC (Physics, Chemistry, Mathematics, Computer Science)",
                "prep_tracks": ["KCET", "JEE", "COMEDK", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Sanskrit)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("PHY-PU", "Physics (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                    ("CHE-PU", "Chemistry (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                    ("MAT-PU", "Mathematics", "CORE", 100, 20, 80, 5.0),
                    ("CS-PU", "Computer Science (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                ],
            },
            "PCME": {
                "title": "PCME (Physics, Chemistry, Mathematics, Electronics)",
                "prep_tracks": ["KCET", "JEE", "COMEDK", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Sanskrit)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("PHY-PU", "Physics (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                    ("CHE-PU", "Chemistry (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                    ("MAT-PU", "Mathematics", "CORE", 100, 20, 80, 5.0),
                    ("ELE-PU", "Electronics (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                ],
            },
            "PCMS": {
                "title": "PCMS (Physics, Chemistry, Mathematics, Statistics)",
                "prep_tracks": ["KCET", "CUET", "ISI / Data Science", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Sanskrit)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("PHY-PU", "Physics (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                    ("CHE-PU", "Chemistry (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                    ("MAT-PU", "Mathematics", "CORE", 100, 20, 80, 5.0),
                    ("STA-PU", "Statistics (Theory + Practical)", "LAB_PRACTICAL", 100, 20, 80, 5.0),
                ],
            },
        },
    },
    "Commerce": {
        "label": "Commerce Stream (PUC)",
        "combinations": {
            "CEBA": {
                "title": "CEBA (Computer Science, Economics, Business Studies, Accountancy)",
                "prep_tracks": ["CA Foundation", "CS / CMA", "CUET", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Sanskrit)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("CS-PU", "Computer Science (Theory + Lab Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                    ("ECO-PU", "Economics", "CORE", 100, 20, 80, 5.0),
                    ("BUS-PU", "Business Studies", "CORE", 100, 20, 80, 5.0),
                    ("ACC-PU", "Accountancy", "CORE", 100, 20, 80, 5.0),
                ],
            },
            "SEBA": {
                "title": "SEBA (Statistics, Economics, Business Studies, Accountancy)",
                "prep_tracks": ["CA Foundation", "CS / CMA", "CUET", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Sanskrit)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("STA-PU", "Statistics", "CORE", 100, 20, 80, 5.0),
                    ("ECO-PU", "Economics", "CORE", 100, 20, 80, 5.0),
                    ("BUS-PU", "Business Studies", "CORE", 100, 20, 80, 5.0),
                    ("ACC-PU", "Accountancy", "CORE", 100, 20, 80, 5.0),
                ],
            },
            "HEBA": {
                "title": "HEBA (History, Economics, Business Studies, Accountancy)",
                "prep_tracks": ["CA Foundation", "CLAT", "CUET", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Sanskrit)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("HIS-PU", "History", "CORE", 100, 20, 80, 5.0),
                    ("ECO-PU", "Economics", "CORE", 100, 20, 80, 5.0),
                    ("BUS-PU", "Business Studies", "CORE", 100, 20, 80, 5.0),
                    ("ACC-PU", "Accountancy", "CORE", 100, 20, 80, 5.0),
                ],
            },
            "MEBA": {
                "title": "MEBA / BEBA (Basic Mathematics, Economics, Business Studies, Accountancy)",
                "prep_tracks": ["CA Foundation", "IPM / BBA", "CUET", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Sanskrit)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("BMAT-PU", "Basic Mathematics", "CORE", 100, 20, 80, 5.0),
                    ("ECO-PU", "Economics", "CORE", 100, 20, 80, 5.0),
                    ("BUS-PU", "Business Studies", "CORE", 100, 20, 80, 5.0),
                    ("ACC-PU", "Accountancy", "CORE", 100, 20, 80, 5.0),
                ],
            },
        },
    },
    "Arts": {
        "label": "Arts & Humanities Stream (PUC)",
        "combinations": {
            "HEPS": {
                "title": "HEPS (History, Economics, Political Science, Sociology)",
                "prep_tracks": ["UPSC / KPSC Foundation", "CLAT", "CUET", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Urdu)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("HIS-PU", "History", "CORE", 100, 20, 80, 5.0),
                    ("ECO-PU", "Economics", "CORE", 100, 20, 80, 5.0),
                    ("POL-PU", "Political Science", "CORE", 100, 20, 80, 5.0),
                    ("SOC-PU", "Sociology", "CORE", 100, 20, 80, 5.0),
                ],
            },
            "HESP": {
                "title": "HESP (History, Economics, Sociology, Psychology)",
                "prep_tracks": ["Psychology / Humanities", "CLAT", "CUET", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Urdu)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("HIS-PU", "History", "CORE", 100, 20, 80, 5.0),
                    ("ECO-PU", "Economics", "CORE", 100, 20, 80, 5.0),
                    ("SOC-PU", "Sociology", "CORE", 100, 20, 80, 5.0),
                    ("PSY-PU", "Psychology (Theory + Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                ],
            },
            "HEPG": {
                "title": "HEPG (History, Economics, Political Science, Geography)",
                "prep_tracks": ["UPSC / KPSC Foundation", "CUET", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Urdu)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("HIS-PU", "History", "CORE", 100, 20, 80, 5.0),
                    ("ECO-PU", "Economics", "CORE", 100, 20, 80, 5.0),
                    ("POL-PU", "Political Science", "CORE", 100, 20, 80, 5.0),
                    ("GEO-PU", "Geography (Theory + Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                ],
            },
            "HEPP": {
                "title": "HEPP (History, Economics, Political Science, Psychology)",
                "prep_tracks": ["CLAT", "Psychology / Civil Services", "CUET", "Board Focus"],
                "subjects": [
                    ("ENG-PU", "English (First Language)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("LANG2-PU", "Second Language (Kannada / Hindi / Urdu)", "LANGUAGE", 100, 20, 80, 4.0),
                    ("HIS-PU", "History", "CORE", 100, 20, 80, 5.0),
                    ("ECO-PU", "Economics", "CORE", 100, 20, 80, 5.0),
                    ("POL-PU", "Political Science", "CORE", 100, 20, 80, 5.0),
                    ("PSY-PU", "Psychology (Theory + Practical)", "LAB_PRACTICAL", 100, 30, 70, 5.0),
                ],
            },
        },
    },
}


DEGREE_PROGRAMS_CATALOG = {
    "B.Sc": {
        "label": "B.Sc (Bachelor of Science)",
        "semesters": 6,
        "combinations": {
            "PMCs (Physics, Maths, Computer Science)": {
                "early": [
                    ("BSC-PHY1", "Mechanics & Properties of Matter", "CORE", 100, 40, 60, 4.0),
                    ("BSC-MAT1", "Algebra & Differential Calculus", "CORE", 100, 40, 60, 4.0),
                    ("BSC-CS1", "Programming Fundamentals & Data Structures", "CORE", 100, 40, 60, 4.0),
                    ("BSC-LAB1", "Physics & Computer Science Practical Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("AECC-ENG", "Generic English & Communication (AECC)", "AECC", 100, 40, 60, 3.0),
                    ("AECC-EVS", "Environmental Studies / Regional Language", "AECC", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("BSC-PHY3", "Optics, Electricity & Magnetism", "CORE", 100, 40, 60, 4.0),
                    ("BSC-MAT3", "Real Analysis & Linear Algebra", "CORE", 100, 40, 60, 4.0),
                    ("BSC-CS3", "Database Management Systems & OOP (Java)", "CORE", 100, 40, 60, 4.0),
                    ("BSC-LAB3", "DBMS & Optics Lab Practical", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("OE-01", "Open Elective (Data Literacy / Finance)", "ELECTIVE", 100, 40, 60, 3.0),
                    ("SEC-01", "Skill Enhancement Course (Python / Digital Fluency)", "SEC_SKILL", 100, 50, 50, 2.0),
                ],
                "late": [
                    ("BSC-PHY5", "Quantum Mechanics & Solid State Physics", "CORE", 100, 40, 60, 4.0),
                    ("BSC-MAT5", "Numerical Methods & Complex Analysis", "CORE", 100, 40, 60, 4.0),
                    ("BSC-CS5", "Operating Systems, Networks & AI Basics", "CORE", 100, 40, 60, 4.0),
                    ("BSC-PRJ", "Major Capstone Project & Viva Voce", "PROJECT", 100, 50, 50, 6.0),
                    ("DSE-01", "Discipline Specific Elective", "ELECTIVE", 100, 40, 60, 3.0),
                ],
            },
            "PCM (Physics, Chemistry, Mathematics)": {
                "early": [
                    ("BSC-PHY1", "Classical Mechanics & Thermodynamics", "CORE", 100, 40, 60, 4.0),
                    ("BSC-CHE1", "Inorganic & Organic Chemistry I", "CORE", 100, 40, 60, 4.0),
                    ("BSC-MAT1", "Calculus & Matrices", "CORE", 100, 40, 60, 4.0),
                    ("BSC-LAB1", "Physics & Chemistry Wet Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("AECC-ENG", "English & Indian Constitution (AECC)", "AECC", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("BSC-PHY3", "Electromagnetism & Wave Optics", "CORE", 100, 40, 60, 4.0),
                    ("BSC-CHE3", "Physical & Analytical Chemistry", "CORE", 100, 40, 60, 4.0),
                    ("BSC-MAT3", "Differential Equations & Abstract Algebra", "CORE", 100, 40, 60, 4.0),
                    ("BSC-LAB3", "Quantitative Analysis & Optics Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("OE-01", "Open Elective", "ELECTIVE", 100, 40, 60, 3.0),
                ],
                "late": [
                    ("BSC-PHY5", "Atomic, Nuclear & Quantum Physics", "CORE", 100, 40, 60, 4.0),
                    ("BSC-CHE5", "Spectroscopy & Coordination Chemistry", "CORE", 100, 40, 60, 4.0),
                    ("BSC-MAT5", "Complex Analysis & Vector Calculus", "CORE", 100, 40, 60, 4.0),
                    ("BSC-PRJ", "Research Project & Lab Viva", "PROJECT", 100, 50, 50, 6.0),
                ],
            },
            "Biotechnology / Life Sciences (BtCM / CBZ)": {
                "early": [
                    ("BSC-BT1", "Cell Biology & Genetics", "CORE", 100, 40, 60, 4.0),
                    ("BSC-CHE1", "General & Biomolecular Chemistry", "CORE", 100, 40, 60, 4.0),
                    ("BSC-MIC1", "General Microbiology / Botany & Zoology", "CORE", 100, 40, 60, 4.0),
                    ("BSC-BLAB", "Biotech & Microbiology Wet Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("AECC-ENG", "English & Environmental Studies (AECC)", "AECC", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("BSC-BT3", "Molecular Biology & Recombinant DNA Tech", "CORE", 100, 40, 60, 4.0),
                    ("BSC-CHE3", "Biochemistry & Enzymology", "CORE", 100, 40, 60, 4.0),
                    ("BSC-MIC3", "Immunology & Microbial Genetics", "CORE", 100, 40, 60, 4.0),
                    ("BSC-BLAB3", "Molecular Biology Practical Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("OE-01", "Open Elective (Bioinformatics)", "ELECTIVE", 100, 40, 60, 3.0),
                ],
                "late": [
                    ("BSC-BT5", "Plant & Animal Biotechnology", "CORE", 100, 40, 60, 4.0),
                    ("BSC-MIC5", "Industrial & Medical Microbiology", "CORE", 100, 40, 60, 4.0),
                    ("BSC-BIOI", "Genomics, Proteomics & Biostatistics", "ELECTIVE", 100, 40, 60, 4.0),
                    ("BSC-PRJ", "Dissertation / Lab Internship Project", "PROJECT", 100, 50, 50, 6.0),
                ],
            },
            "Computer Science & Data Science": {
                "early": [
                    ("DSC-101", "Python Programming for Data Science", "CORE", 100, 40, 60, 4.0),
                    ("DSC-102", "Discrete Mathematics & Probability", "CORE", 100, 40, 60, 4.0),
                    ("DSC-103", "Computer Organization & Digital Logic", "CORE", 100, 40, 60, 4.0),
                    ("DSC-LAB1", "Python & Statistics Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("AECC-ENG", "Technical Communication (AECC)", "AECC", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("DSC-301", "Data Structures & Algorithms", "CORE", 100, 40, 60, 4.0),
                    ("DSC-302", "Relational DBMS & SQL Analytics", "CORE", 100, 40, 60, 4.0),
                    ("DSC-303", "Statistical Inference & Linear Algebra", "CORE", 100, 40, 60, 4.0),
                    ("DSC-LAB3", "SQL & Data Visualization Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("SEC-DS", "Power BI / Data Engineering Tools (SEC)", "SEC_SKILL", 100, 50, 50, 2.0),
                ],
                "late": [
                    ("DSC-501", "Machine Learning & Deep Learning", "CORE", 100, 40, 60, 4.0),
                    ("DSC-502", "Big Data & Cloud Computing", "CORE", 100, 40, 60, 4.0),
                    ("DSC-503", "Natural Language Processing (Elective)", "ELECTIVE", 100, 40, 60, 3.0),
                    ("DSC-PRJ", "Industry Capstone Project & Internship", "PROJECT", 100, 50, 50, 6.0),
                ],
            },
        },
    },
    "B.Com": {
        "label": "B.Com (Bachelor of Commerce)",
        "semesters": 6,
        "combinations": {
            "General Commerce": {
                "early": [
                    ("BCM-101", "Financial Accounting I", "CORE", 100, 40, 60, 4.0),
                    ("BCM-102", "Management Principles & Applications", "CORE", 100, 40, 60, 4.0),
                    ("BCM-103", "Business Economics & Markets", "CORE", 100, 40, 60, 4.0),
                    ("BCM-104", "Corporate Law & Business Regulations", "CORE", 100, 40, 60, 4.0),
                    ("AECC-ENG", "Business English & Regional Language (AECC)", "AECC", 100, 40, 60, 3.0),
                    ("SEC-DIG", "Digital Fluency & Spreadsheet Accounting (SEC)", "SEC_SKILL", 100, 50, 50, 2.0),
                ],
                "mid": [
                    ("BCM-301", "Corporate Accounting", "CORE", 100, 40, 60, 4.0),
                    ("BCM-302", "Cost & Management Accounting", "CORE", 100, 40, 60, 4.0),
                    ("BCM-303", "Business Statistics & Quantitative Techniques", "CORE", 100, 40, 60, 4.0),
                    ("BCM-304", "Banking Law & Financial Services", "CORE", 100, 40, 60, 4.0),
                    ("OE-COM", "Open Elective (E-Commerce / Personal Finance)", "ELECTIVE", 100, 40, 60, 3.0),
                ],
                "late": [
                    ("BCM-501", "Income Tax Law & Practice", "CORE", 100, 40, 60, 4.0),
                    ("BCM-502", "GST & Indirect Taxes", "CORE", 100, 40, 60, 4.0),
                    ("BCM-503", "Auditing & Corporate Governance", "CORE", 100, 40, 60, 4.0),
                    ("BCM-504", "Financial Management", "CORE", 100, 40, 60, 4.0),
                    ("BCM-PRJ", "Commerce Internship / Project Report", "PROJECT", 100, 50, 50, 4.0),
                ],
            },
            "Accounting & Finance": {
                "early": [
                    ("BAF-101", "Financial Accounting & Reporting", "CORE", 100, 40, 60, 4.0),
                    ("BAF-102", "Microeconomics & Business Environment", "CORE", 100, 40, 60, 4.0),
                    ("BAF-103", "Business Mathematics & Quantitative Methods", "CORE", 100, 40, 60, 4.0),
                    ("BAF-104", "Tally Prime & Accounting Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("AECC-ENG", "Business Communication (AECC)", "AECC", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("BAF-301", "Advanced Corporate Accounting (Ind AS / IFRS)", "CORE", 100, 40, 60, 4.0),
                    ("BAF-302", "Financial Markets & Institutions", "CORE", 100, 40, 60, 4.0),
                    ("BAF-303", "Direct Taxation (Income Tax)", "CORE", 100, 40, 60, 4.0),
                    ("BAF-304", "Cost Accounting & Budgeting", "CORE", 100, 40, 60, 4.0),
                    ("OE-FIN", "Open Elective (FinTech & Payments)", "ELECTIVE", 100, 40, 60, 3.0),
                ],
                "late": [
                    ("BAF-501", "Investment Analysis & Portfolio Management", "CORE", 100, 40, 60, 4.0),
                    ("BAF-502", "Goods & Services Tax (GST) Compliance", "CORE", 100, 40, 60, 4.0),
                    ("BAF-503", "Security Analysis, Derivatives & Risk", "ELECTIVE", 100, 40, 60, 4.0),
                    ("BAF-PRJ", "CA/Audit Firm Internship & Viva", "PROJECT", 100, 50, 50, 6.0),
                ],
            },
        },
    },
    "BBA": {
        "label": "BBA (Bachelor of Business Administration)",
        "semesters": 6,
        "combinations": {
            "General Management": {
                "early": [
                    ("BBA-101", "Principles of Management", "CORE", 100, 40, 60, 4.0),
                    ("BBA-102", "Organizational Behaviour", "CORE", 100, 40, 60, 4.0),
                    ("BBA-103", "Financial Accounting for Managers", "CORE", 100, 40, 60, 4.0),
                    ("BBA-104", "Managerial Economics", "CORE", 100, 40, 60, 4.0),
                    ("AECC-BC", "Corporate Communication & Soft Skills (AECC)", "AECC", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("BBA-301", "Marketing Management", "CORE", 100, 40, 60, 4.0),
                    ("BBA-302", "Human Resource Management", "CORE", 100, 40, 60, 4.0),
                    ("BBA-303", "Financial Management", "CORE", 100, 40, 60, 4.0),
                    ("BBA-304", "Business Research Methods & Statistics", "CORE", 100, 40, 60, 4.0),
                    ("SEC-XL", "Business Analytics & Excel Modelling (SEC)", "SEC_SKILL", 100, 50, 50, 2.0),
                ],
                "late": [
                    ("BBA-501", "Strategic Management & Business Policy", "CORE", 100, 40, 60, 4.0),
                    ("BBA-502", "Entrepreneurship & Startup Management", "CORE", 100, 40, 60, 4.0),
                    ("BBA-503", "Operations & Supply Chain Management", "CORE", 100, 40, 60, 4.0),
                    ("BBA-504", "Digital Marketing / Corporate Finance (Elective)", "ELECTIVE", 100, 40, 60, 3.0),
                    ("BBA-PRJ", "Summer Corporate Internship & Project", "PROJECT", 100, 50, 50, 6.0),
                ],
            },
            "Business Analytics & Digital Marketing": {
                "early": [
                    ("BBA-101", "Foundations of Management & Strategy", "CORE", 100, 40, 60, 4.0),
                    ("BBA-102", "Business Statistics & Quantitative Analysis", "CORE", 100, 40, 60, 4.0),
                    ("BBA-103", "Consumer Behaviour & Marketing Basics", "CORE", 100, 40, 60, 4.0),
                    ("BBA-LAB", "Excel & SQL for Business Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("AECC-BC", "Executive Communication (AECC)", "AECC", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("BBA-301", "SEO, Performance Ads & Social Media Marketing", "CORE", 100, 40, 60, 4.0),
                    ("BBA-302", "Data Visualization (Power BI / Tableau)", "CORE", 100, 40, 60, 4.0),
                    ("BBA-303", "Brand Management & CRM Systems", "CORE", 100, 40, 60, 4.0),
                    ("BBA-304", "Corporate Finance & Unit Economics", "CORE", 100, 40, 60, 4.0),
                ],
                "late": [
                    ("BBA-501", "Predictive Marketing Analytics", "CORE", 100, 40, 60, 4.0),
                    ("BBA-502", "E-Commerce Strategy & Growth", "CORE", 100, 40, 60, 4.0),
                    ("BBA-PRJ", "Live Industry Campaign / Analytics Capstone", "PROJECT", 100, 50, 50, 6.0),
                ],
            },
        },
    },
    "BCA": {
        "label": "BCA (Bachelor of Computer Applications)",
        "semesters": 6,
        "combinations": {
            "Core Computer Applications": {
                "early": [
                    ("BCA-101", "Problem Solving Techniques using C / Python", "CORE", 100, 40, 60, 4.0),
                    ("BCA-102", "Discrete Mathematics & Statistics", "CORE", 100, 40, 60, 4.0),
                    ("BCA-103", "Computer Architecture & Digital Electronics", "CORE", 100, 40, 60, 4.0),
                    ("BCA-LAB1", "C / Python Programming Practical Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("AECC-ENG", "English & Professional Communication (AECC)", "AECC", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("BCA-301", "Data Structures & Algorithms", "CORE", 100, 40, 60, 4.0),
                    ("BCA-302", "Database Management Systems (SQL & NoSQL)", "CORE", 100, 40, 60, 4.0),
                    ("BCA-303", "Object-Oriented Programming with Java", "CORE", 100, 40, 60, 4.0),
                    ("BCA-304", "Operating Systems & Computer Networks", "CORE", 100, 40, 60, 4.0),
                    ("BCA-LAB3", "DBMS & Java Practical Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("SEC-WEB", "Full-Stack Web Technologies (HTML/JS/API)", "SEC_SKILL", 100, 50, 50, 2.0),
                ],
                "late": [
                    ("BCA-501", "Software Engineering & Agile DevOps", "CORE", 100, 40, 60, 4.0),
                    ("BCA-502", "Artificial Intelligence & Machine Learning", "CORE", 100, 40, 60, 4.0),
                    ("BCA-503", "Cloud Computing & Cyber Security (Elective)", "ELECTIVE", 100, 40, 60, 3.0),
                    ("BCA-LAB5", "Web & AI Lab Practical", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("BCA-PRJ", "Major Software Development Project & Viva", "PROJECT", 100, 50, 50, 6.0),
                ],
            },
        },
    },
    "B.A.": {
        "label": "B.A. (Bachelor of Arts)",
        "semesters": 6,
        "combinations": {
            "HEP (History, Economics, Political Science)": {
                "early": [
                    ("BA-HIS1", "Ancient & Medieval Indian History", "CORE", 100, 40, 60, 4.0),
                    ("BA-ECO1", "Microeconomics & Indian Economy", "CORE", 100, 40, 60, 4.0),
                    ("BA-POL1", "Political Theory & Indian Constitution", "CORE", 100, 40, 60, 4.0),
                    ("AECC-ENG", "English Literature & Language (AECC)", "AECC", 100, 40, 60, 3.0),
                    ("AECC-LAN", "Regional Language (Kannada / Hindi / Urdu)", "LANGUAGE", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("BA-HIS3", "Modern Indian & World History", "CORE", 100, 40, 60, 4.0),
                    ("BA-ECO3", "Macroeconomics & Public Finance", "CORE", 100, 40, 60, 4.0),
                    ("BA-POL3", "Public Administration & International Relations", "CORE", 100, 40, 60, 4.0),
                    ("OE-HUM", "Open Elective (Human Rights / Ethics)", "ELECTIVE", 100, 40, 60, 3.0),
                ],
                "late": [
                    ("BA-HIS5", "Contemporary India & Historiography", "CORE", 100, 40, 60, 4.0),
                    ("BA-ECO5", "Development Economics & International Trade", "CORE", 100, 40, 60, 4.0),
                    ("BA-POL5", "Comparative Government & Foreign Policy", "CORE", 100, 40, 60, 4.0),
                    ("BA-PRJ", "Research Seminar / Field Dissertation", "PROJECT", 100, 50, 50, 4.0),
                ],
            },
            "Psychology, Journalism & English": {
                "early": [
                    ("BA-PSY1", "Foundations of General Psychology", "CORE", 100, 40, 60, 4.0),
                    ("BA-JRN1", "Introduction to Journalism & Mass Media", "CORE", 100, 40, 60, 4.0),
                    ("BA-ENG1", "British & Indian English Literature", "CORE", 100, 40, 60, 4.0),
                    ("BA-PLAB", "Experimental Psychology Practical Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("AECC-COM", "Academic Writing & Communication (AECC)", "AECC", 100, 40, 60, 3.0),
                ],
                "mid": [
                    ("BA-PSY3", "Developmental & Social Psychology", "CORE", 100, 40, 60, 4.0),
                    ("BA-JRN3", "Reporting, Editing & Digital Media", "CORE", 100, 40, 60, 4.0),
                    ("BA-ENG3", "Literary Criticism & Modern Drama", "CORE", 100, 40, 60, 4.0),
                    ("SEC-MED", "Media Production & Content Studio (SEC)", "SEC_SKILL", 100, 50, 50, 2.0),
                ],
                "late": [
                    ("BA-PSY5", "Abnormal & Counselling Psychology", "CORE", 100, 40, 60, 4.0),
                    ("BA-JRN5", "Media Law, Ethics & Broadcast Journalism", "CORE", 100, 40, 60, 4.0),
                    ("BA-PRJ", "Media Portfolio / Counselling Internship", "PROJECT", 100, 50, 50, 6.0),
                ],
            },
        },
    },
    "B.E. / B.Tech": {
        "label": "B.E. / B.Tech (Engineering)",
        "semesters": 8,
        "combinations": {
            "Computer Science & Engineering (CSE)": {
                "early": [
                    ("BE-MAT1", "Engineering Mathematics", "CORE", 100, 40, 60, 4.0),
                    ("BE-PHY1", "Engineering Physics / Chemistry", "CORE", 100, 40, 60, 4.0),
                    ("BE-CS1", "Programming for Problem Solving (C/Python)", "CORE", 100, 40, 60, 4.0),
                    ("BE-LAB1", "Engineering Workshop & Programming Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("AECC-ENG", "Technical English & Engineering Ethics", "AECC", 100, 40, 60, 2.0),
                ],
                "mid": [
                    ("BE-CS3", "Data Structures, Algorithms & Discrete Math", "CORE", 100, 40, 60, 4.0),
                    ("BE-CS4", "Operating Systems & Computer Organization", "CORE", 100, 40, 60, 4.0),
                    ("BE-CS5", "Database Management Systems & Networks", "CORE", 100, 40, 60, 4.0),
                    ("BE-LAB3", "Algorithms & DBMS Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                    ("OE-ENG", "Open Elective", "ELECTIVE", 100, 40, 60, 3.0),
                ],
                "late": [
                    ("BE-CS7", "Machine Learning, Cloud & Distributed Systems", "CORE", 100, 40, 60, 4.0),
                    ("BE-CS8", "Compiler Design & Information Security", "CORE", 100, 40, 60, 4.0),
                    ("BE-PE", "Professional Elective", "ELECTIVE", 100, 40, 60, 3.0),
                    ("BE-PRJ", "Major Engineering Project & Industry Internship", "PROJECT", 100, 50, 50, 8.0),
                ],
            },
            "Electronics & Communication (ECE)": {
                "early": [
                    ("BE-MAT1", "Engineering Mathematics", "CORE", 100, 40, 60, 4.0),
                    ("BE-EC1", "Basic Electronics & Network Analysis", "CORE", 100, 40, 60, 4.0),
                    ("BE-EC2", "Digital System Design", "CORE", 100, 40, 60, 4.0),
                    ("BE-ELAB", "Analog & Digital Electronics Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                ],
                "mid": [
                    ("BE-EC3", "Signals, Systems & Communication Theory", "CORE", 100, 40, 60, 4.0),
                    ("BE-EC4", "Microcontrollers & Embedded Systems", "CORE", 100, 40, 60, 4.0),
                    ("BE-EC5", "Control Systems & Electromagnetic Waves", "CORE", 100, 40, 60, 4.0),
                    ("BE-ELAB3", "Embedded & Communication Lab", "LAB_PRACTICAL", 100, 50, 50, 2.0),
                ],
                "late": [
                    ("BE-EC7", "VLSI Design & Digital Signal Processing", "CORE", 100, 40, 60, 4.0),
                    ("BE-EC8", "Wireless, IoT & Optical Networks", "CORE", 100, 40, 60, 4.0),
                    ("BE-PRJ", "Hardware / IoT Capstone Project & Viva", "PROJECT", 100, 50, 50, 8.0),
                ],
            },
        },
    },
}


def get_catalog_subjects(program_level: str, stream: str, combination: str, semester_no: int = 0, second_language: str = "") -> list:
    """Resolve curated subjects for a PU or Degree stream/combination/semester."""
    lvl = (program_level or "").strip().upper()
    if lvl == "PU":
        st_obj = PU_STREAMS_CATALOG.get(stream) or next(iter(PU_STREAMS_CATALOG.values()))
        comb_obj = (st_obj.get("combinations") or {}).get(combination) or next(iter((st_obj.get("combinations") or {}).values()))
        raw_subs = list(comb_obj.get("subjects") or [])
        out = []
        for code, name, stype, tot, imax, emax, cr in raw_subs:
            final_name = name
            if code == "LANG2-PU" and (second_language or "").strip():
                final_name = f"{second_language.strip()} (Second Language)"
            out.append({
                "subject_code": code,
                "name": final_name,
                "subject_type": stype,
                "default_total_marks": float(tot),
                "internal_max": float(imax),
                "external_max": float(emax),
                "credits": float(cr),
            })
        return out
    if lvl == "DEGREE":
        prog_obj = DEGREE_PROGRAMS_CATALOG.get(stream) or next(iter(DEGREE_PROGRAMS_CATALOG.values()))
        comb_obj = (prog_obj.get("combinations") or {}).get(combination) or next(iter((prog_obj.get("combinations") or {}).values()))
        sem = int(semester_no or 1)
        band = "early" if sem <= 2 else ("mid" if sem <= 4 else "late")
        raw_subs = list(comb_obj.get(band) or comb_obj.get("early") or [])
        return [
            {
                "subject_code": code,
                "name": name,
                "subject_type": stype,
                "default_total_marks": float(tot),
                "internal_max": float(imax),
                "external_max": float(emax),
                "credits": float(cr),
            }
            for code, name, stype, tot, imax, emax, cr in raw_subs
        ]
    return []


def _default_feature_access_for_level(education_level: str) -> dict:
    lvl = (education_level or "K10_SCHOOL").strip().upper()
    fa = {
        "platforms": dict(DEFAULT_SCHOOL_FEATURE_ACCESS["platforms"]),
        "modules": dict(DEFAULT_SCHOOL_FEATURE_ACCESS["modules"]),
    }
    if lvl == "PU_COLLEGE":
        fa["modules"]["pu_college"] = True
        fa["modules"]["degree_college"] = False
        fa["modules"]["college_academics"] = True
        fa["modules"]["college_compliance"] = True
    elif lvl == "DEGREE_COLLEGE":
        fa["modules"]["pu_college"] = False
        fa["modules"]["degree_college"] = True
        fa["modules"]["college_academics"] = True
        fa["modules"]["college_compliance"] = True
    elif lvl == "COMPOSITE":
        fa["modules"]["pu_college"] = True
        fa["modules"]["degree_college"] = True
        fa["modules"]["college_academics"] = True
        fa["modules"]["college_compliance"] = True
    else:
        fa["modules"]["pu_college"] = False
        fa["modules"]["degree_college"] = False
        fa["modules"]["college_academics"] = False
        fa["modules"]["college_compliance"] = False
    return fa


DEFAULT_SCHOOL_FEATURE_ACCESS = {
    "platforms": {
        "prototype": True,
        "app": True,
        "main_system": True,
        "database": True,
    },
    "modules": {
        "details": True,
        "attendance": True,
        "reports": True,
        "diary": True,
        "notices": True,
        "analytics": True,
        "hpc": True,
        "fees": True,
        "certs": True,
        "calendar": True,
        "ptm": True,
        "teachers": True,
        "exam_feedback": True,
        "leaves": True,
        "schedule": True,
        "pu_college": False,
        "degree_college": False,
        "college_academics": False,
        "college_compliance": False,
    },
}


def normalize_feature_access(raw: Optional[dict]) -> dict:
    """Return complete, sanitized Main Admin feature & platform access grants for a school."""
    src = raw if isinstance(raw, dict) else {}
    p_src = src.get("platforms") if isinstance(src.get("platforms"), dict) else {}
    m_src = src.get("modules") if isinstance(src.get("modules"), dict) else {}
    return {
        "platforms": {
            k: bool(p_src.get(k, dv)) for k, dv in DEFAULT_SCHOOL_FEATURE_ACCESS["platforms"].items()
        },
        "modules": {
            k: bool(m_src.get(k, dv)) for k, dv in DEFAULT_SCHOOL_FEATURE_ACCESS["modules"].items()
        },
    }


DEFAULT_UI_PREFERENCES = {
    "scrollable_sidebar": True,
    "hide_active_class_in_leaves": True,
    "hide_active_class_in_schedule": True,
    "hide_active_class_all_views": False,
}


def normalize_ui_preferences(raw: Optional[dict]) -> dict:
    """Return complete, sanitized UI layout preferences per school (synced across Admin, Prototype & App)."""
    src = raw if isinstance(raw, dict) else {}
    return {k: bool(src.get(k, dv)) for k, dv in DEFAULT_UI_PREFERENCES.items()}


RESERVED_SLUGS = {
    "api", "admin", "login", "prototype", "website", "assets", "app",
    "docs", "redoc", "openapi", "static", "dashboard", "health", "favicon.ico",
}


def make_school_slug(name: str, udise: str = "") -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")[:60]
    if not base or base in RESERVED_SLUGS:
        base = f"school-{udise[-4:]}" if udise else "school-org"
    return base


def ensure_unique_school_slug(cur, desired_slug: str, exclude_school_id: Optional[int] = None) -> str:
    base = make_school_slug(desired_slug)
    candidate = base
    suffix = 2
    while True:
        if exclude_school_id is not None:
            cur.execute("SELECT id FROM schools WHERE LOWER(slug) = LOWER(%s) AND id != %s LIMIT 1;", (candidate, exclude_school_id))
        else:
            cur.execute("SELECT id FROM schools WHERE LOWER(slug) = LOWER(%s) LIMIT 1;", (candidate,))
        if not cur.fetchone() and candidate not in RESERVED_SLUGS:
            return candidate
        candidate = f"{base[:54]}-{suffix}"
        suffix += 1


def clean_hex_color(raw: Optional[str], default: str = "#4f46e5") -> str:
    c = (raw or "").strip()
    if not c:
        return default
    if re.fullmatch(r"#[0-9a-fA-F]{6}", c) or re.fullmatch(r"#[0-9a-fA-F]{3}", c):
        return c.lower()
    return default


def build_school_login_urls(slug: str) -> dict:
    s = re.sub(r"[^a-z0-9-]+", "", (slug or "school").strip().lower()) or "school"
    return {
        "management": f"/{s}/login/management",
        "teacher": f"/{s}/login/teacher",
        "student": f"/{s}/login/student",
        "dashboard": f"/{s}/dashboard",
        "app": f"/{s}/app",
    }


def extract_school_domain(domain_email: Optional[str], slug: str = "", short_name: str = "", udise: str = "") -> str:
    raw = (domain_email or "").strip().lower()
    if "@" in raw:
        dom = raw.split("@", 1)[1].strip().lstrip("@")
        if dom:
            return dom
    elif raw and "." in raw and " " not in raw:
        return raw.lstrip("@")
    fallback_slug = (slug or make_school_slug(short_name, udise) or "school").strip("-")
    return f"{fallback_slug}.shikshalite.in"


def normalize_domain_email(raw_domain_email: Optional[str], slug: str = "", short_name: str = "", udise: str = "") -> str:
    raw = (raw_domain_email or "").strip().lower()
    if not raw:
        dom = extract_school_domain("", slug, short_name, udise)
        return f"office@{dom}"
    if "@" in raw:
        local, dom = raw.split("@", 1)
        dom = dom.strip()
        local = local.strip() or "office"
        if not dom or "." not in dom:
            raise HTTPException(status_code=400, detail="Enter a valid School Domain Email (e.g. office@myschool.edu.in)")
        return f"{local}@{dom}"[:160]
    if "." in raw and " " not in raw:
        return f"office@{raw.lstrip('@')}"[:160]
    raise HTTPException(status_code=400, detail="Enter a valid School Domain Email (e.g. office@myschool.edu.in)")


def build_domain_username(local_hint: str, school_row: dict, fallback_prefix: str = "user") -> str:
    dom = extract_school_domain(
        school_row.get("domain_email"),
        school_row.get("slug") or "",
        school_row.get("short_name") or school_row.get("name") or "",
        school_row.get("udise") or "",
    )
    raw = (local_hint or "").strip().lower()
    if "@" in raw:
        local = raw.split("@", 1)[0]
    else:
        local = raw
    local = re.sub(r"[^a-z0-9._-]+", ".", local).strip(".")
    if not local:
        local = fallback_prefix
    return f"{local}@{dom}"[:160]


def mask_contact(contact: str) -> str:
    c = (contact or "").strip()
    if "@" in c:
        u, d = c.split("@", 1)
        u_mask = (u[:2] + "***") if len(u) > 2 else (u[:1] + "***")
        return f"{u_mask}@{d}"
    digits = re.sub(r"\D+", "", c)
    if len(digits) >= 4:
        return f"******{digits[-4:]}"
    return "registered contact"


def serialize_school_row(row, stats: Optional[dict] = None):
    if row is None:
        return None
    d = dict(row)
    d["role_permissions"] = normalize_role_permissions(d.get("role_permissions"))
    d["feature_access"] = normalize_feature_access(d.get("feature_access"))
    d["ui_preferences"] = normalize_ui_preferences(d.get("ui_preferences"))
    d["slug"] = d.get("slug") or make_school_slug(d.get("short_name") or d.get("name") or "", d.get("udise") or "")
    d["branch"] = (d.get("branch") or "").strip()
    d["domain_email"] = (d.get("domain_email") or "").strip() or f"office@{extract_school_domain('', d['slug'], d.get('short_name') or '', d.get('udise') or '')}"
    d["email_domain"] = extract_school_domain(d["domain_email"], d["slug"], d.get("short_name") or "", d.get("udise") or "")
    d["logo_url"] = (d.get("logo_url") or "").strip()
    d["primary_color"] = clean_hex_color(d.get("primary_color"), "#059669" if d.get("school_type") == "GOVERNMENT" else "#4f46e5")
    d["welcome_message"] = (d.get("welcome_message") or "").strip()
    d["login_urls"] = build_school_login_urls(d["slug"])
    d["status"] = (d.get("status") or "ACTIVE").upper()
    d["is_default"] = bool(d.get("is_default"))
    el = infer_education_level(
        d.get("name") or "",
        d.get("short_name") or "",
        explicit_level=d.get("education_level"),
        feature_access=d["feature_access"],
        allow_explicit_k10=True,
    )
    d["education_level"] = el if el in ALLOWED_EDUCATION_LEVELS else "K10_SCHOOL"
    d.update(get_institution_faculty_labels(d["education_level"]))
    if stats is not None:
        d["stats"] = stats
    return d


def get_school_permissions(cur, school_id: Optional[int]) -> dict:
    if school_id is None:
        return normalize_role_permissions(None)
    cur.execute("SELECT role_permissions FROM schools WHERE id = %s;", (school_id,))
    row = cur.fetchone()
    return normalize_role_permissions(row["role_permissions"] if row else None)


def redact_student_for_view(student_dict: dict, view: str, role_perms: dict) -> dict:
    """Apply school-configured detail field visibility for teacher/student views."""
    v = (view or "management").strip().lower()
    if v not in ("teacher", "student"):
        return student_dict
    d = dict(student_dict)
    fields_cfg = (role_perms.get(v) or {}).get("details_fields") or {}
    if not fields_cfg.get("basic_birth", True):
        d["admission_date"] = ""
        d["dob"] = ""
    if not fields_cfg.get("address", True):
        for col in ("address_line1", "address_line2", "city", "state", "pincode"):
            d[col] = ""
    if not fields_cfg.get("parents", True):
        for col in ("father_name", "father_occupation", "mother_name", "mother_occupation"):
            d[col] = ""
    if not fields_cfg.get("contacts", True):
        for col in ("student_phone", "parent_phone", "father_phone", "mother_phone", "guardian_phone"):
            d[col] = ""
        # Keep alert_contacts intact ONLY if whatsapp_alerts feature is allowed for this role
        wa_allowed = bool(((role_perms.get(v) or {}).get("features") or {}).get("whatsapp_alerts", False))
        if not wa_allowed:
            d["alert_contacts"] = {"target_type": "NONE", "recipients": [], "guardian_fallback": None}
    if not fields_cfg.get("guardian", True):
        for col in ("guardian_name", "guardian_relation", "guardian_phone"):
            d[col] = ""
    if not fields_cfg.get("commute", True):
        d["commute_mode"] = ""
        d["commute_details"] = ""
    if not fields_cfg.get("dpdp", False):
        d["dpdp_consent"] = None
    return d


DEFAULT_DPDP_CONSENT = {
    "academic": True,
    "whatsapp": True,
    "photos": False,
    "guardian_name": "",
    "consented_on": "",
}

DEFAULT_PARAKH_VOICES = {
    "stage": "PREPARATORY",
    "self_reflection": "",
    "peer_feedback": "",
    "parent_input": "",
    "domains": {
        "cognitive": "Proficient",
        "socio_emotional": "Proficient",
        "physical_art": "Proficient",
    },
}


MAX_PHOTO_DATA_LEN = 380_000  # ~280 KB base64 passport photo


def validate_passport_photo(raw: Optional[str]) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if not re.match(r"^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$", val):
        raise HTTPException(status_code=400, detail="Passport photo must be a valid JPEG, PNG, or WebP image.")
    if len(val) > MAX_PHOTO_DATA_LEN:
        raise HTTPException(status_code=400, detail="Passport photo is too large (max ~280 KB after compression).")
    return val


def sanitize_student_row(row, allow_photo: bool = False):
    """Return student dict without legacy OMR or caste/category fields, enforcing Student-View-only photo visibility."""
    if row is None:
        return None
    d = dict(row)
    d.pop("omr_score", None)
    d.pop("category", None)
    for col in STUDENT_DETAIL_TEXT_FIELDS:
        if d.get(col) is None:
            d[col] = ""
    if d.get("parent_phone") is None:
        d["parent_phone"] = ""
    raw_photo = (d.get("photo_data") or "").strip()
    d["has_photo"] = bool(raw_photo)
    d["photo_data"] = raw_photo if allow_photo else ""
    raw_consent = d.get("dpdp_consent")
    d["dpdp_consent"] = {**DEFAULT_DPDP_CONSENT, **(raw_consent if isinstance(raw_consent, dict) else {})}
    raw_parakh = d.get("parakh_voices")
    merged_parakh = {**DEFAULT_PARAKH_VOICES, **(raw_parakh if isinstance(raw_parakh, dict) else {})}
    merged_parakh["domains"] = {
        **DEFAULT_PARAKH_VOICES["domains"],
        **(merged_parakh.get("domains") if isinstance(merged_parakh.get("domains"), dict) else {}),
    }
    d["parakh_voices"] = merged_parakh
    d["erased"] = bool(d.get("erased"))
    d["erased_at"] = d.get("erased_at") or ""
    d["alert_contacts"] = build_alert_contacts(d)
    return d


def sanitize_teacher_row(row, allow_photo: bool = False):
    """Return teacher dict with extended profile fields, enforcing Teacher-View-only photo visibility."""
    if row is None:
        return None
    d = dict(row)
    for col in (
        "emp_code", "full_name", "subject", "assigned_classes", "phone", "status",
        "primary_class_section", "experience_years", "education", "email",
        "alt_phone", "dob", "joining_date", "address", "emergency_contact", "login_pin",
    ):
        if d.get(col) is None:
            d[col] = ""
    d["is_primary_teacher"] = bool(d.get("is_primary_teacher"))
    d["is_subject_teacher"] = True if d.get("is_subject_teacher") is None else bool(d.get("is_subject_teacher"))
    d["is_sub_coordinator"] = bool(d.get("is_sub_coordinator"))
    raw_photo = (d.get("photo_data") or "").strip()
    d["has_photo"] = bool(raw_photo)
    d["photo_data"] = raw_photo if allow_photo else ""
    return d


def build_student_report_dict(cur, student_row, test_row, subjects_rows, view: str = "management", show_raw_marks: Optional[bool] = None):
    """Build a computed report for one student & test. Honors management raw-marks permission for teacher/student views."""
    student_id = student_row["id"]
    clean_view = (view or "management").strip().lower()
    if clean_view not in ("management", "teacher", "student"):
        clean_view = "management"
    if show_raw_marks is None:
        hide_raw = (clean_view == "student")
    else:
        hide_raw = (clean_view != "management") and (not bool(show_raw_marks))
    is_student_view = hide_raw

    marks_by_subject = {}
    remark_text = student_row.get("remarks") or ""

    if test_row is not None:
        cur.execute(
            """
            SELECT subject_id, obtained_marks, total_marks, internal_marks, external_marks
            FROM student_marks
            WHERE student_id = %s AND test_id = %s;
            """,
            (student_id, test_row["id"]),
        )
        for m in cur.fetchall():
            marks_by_subject[m["subject_id"]] = (
                float(m["obtained_marks"]),
                float(m["total_marks"]),
                float(m["internal_marks"]) if m.get("internal_marks") is not None else None,
                float(m["external_marks"]) if m.get("external_marks") is not None else None,
            )

        cur.execute(
            """
            SELECT remark FROM student_test_remarks
            WHERE student_id = %s AND test_id = %s;
            """,
            (student_id, test_row["id"]),
        )
        r_row = cur.fetchone()
        if r_row is not None and r_row["remark"] is not None:
            remark_text = r_row["remark"]

    subject_entries = []
    overall_obtained = 0.0
    overall_total = 0.0
    entered_count = 0
    weighted_gp = 0.0
    total_credits = 0.0
    earned_credits = 0.0

    for sub in subjects_rows:
        sid = sub["id"]
        default_tot = float(sub["default_total_marks"])
        sub_credits = float(sub.get("credits") or 0)
        sub_code = sub.get("subject_code") or ""
        sub_type = sub.get("subject_type") or "CORE"
        sub_imax = float(sub.get("internal_max") or 0)
        sub_emax = float(sub.get("external_max") or default_tot)

        if sid in marks_by_subject:
            obt, tot, imarks, emarks = marks_by_subject[sid]
            pct = round((obt / tot) * 100, 2) if tot > 0 else 0.0
            grd = compute_grade(pct)
            ugc_grd, ugc_gp = compute_ugc_grade_point(pct)
            overall_obtained += obt
            overall_total += tot
            entered_count += 1
            if sub_credits > 0:
                total_credits += sub_credits
                weighted_gp += sub_credits * ugc_gp
                if ugc_gp > 0:
                    earned_credits += sub_credits
            if is_student_view:
                subject_entries.append({
                    "subject_id": sid,
                    "subject_code": sub_code,
                    "subject_name": sub["name"],
                    "subject_type": sub_type,
                    "credits": sub_credits,
                    "grade": grd,
                    "ugc_grade": ugc_grd,
                    "grade_point": ugc_gp,
                    "entered": True,
                })
            else:
                subject_entries.append({
                    "subject_id": sid,
                    "subject_code": sub_code,
                    "subject_name": sub["name"],
                    "subject_type": sub_type,
                    "credits": sub_credits,
                    "internal_max": sub_imax,
                    "external_max": sub_emax,
                    "internal_marks": imarks,
                    "external_marks": emarks,
                    "obtained_marks": obt,
                    "total_marks": tot,
                    "percentage": pct,
                    "grade": grd,
                    "ugc_grade": ugc_grd,
                    "grade_point": ugc_gp,
                    "entered": True,
                })
        else:
            if is_student_view:
                subject_entries.append({
                    "subject_id": sid,
                    "subject_code": sub_code,
                    "subject_name": sub["name"],
                    "subject_type": sub_type,
                    "credits": sub_credits,
                    "grade": "N/A",
                    "ugc_grade": "N/A",
                    "grade_point": None,
                    "entered": False,
                })
            else:
                subject_entries.append({
                    "subject_id": sid,
                    "subject_code": sub_code,
                    "subject_name": sub["name"],
                    "subject_type": sub_type,
                    "credits": sub_credits,
                    "internal_max": sub_imax,
                    "external_max": sub_emax,
                    "internal_marks": None,
                    "external_marks": None,
                    "obtained_marks": None,
                    "total_marks": default_tot,
                    "percentage": None,
                    "grade": "N/A",
                    "ugc_grade": "N/A",
                    "grade_point": None,
                    "entered": False,
                })

    overall_pct = round((overall_obtained / overall_total) * 100, 2) if overall_total > 0 else None
    overall_grade = compute_grade(overall_pct)
    sgpa = round(weighted_gp / total_credits, 2) if total_credits > 0 else None

    report = {
        "student_id": student_id,
        "roll_no": student_row["roll_no"],
        "full_name": student_row["full_name"],
        "grade": student_row["grade"],
        "test_id": test_row["id"] if test_row else None,
        "test_name": test_row["name"] if test_row else None,
        "test_date": test_row["test_date"] if test_row else "",
        "subjects": subject_entries,
        "entered_subjects": entered_count,
        "overall_grade": overall_grade,
        "sgpa": sgpa,
        "total_credits": round(total_credits, 1),
        "earned_credits": round(earned_credits, 1),
        "pu_standing": compute_pu_class_standing(overall_pct),
        "remark": remark_text,
        "view": clean_view,
        "show_raw_marks": not hide_raw,
    }

    if not is_student_view:
        report["overall_obtained"] = round(overall_obtained, 2) if entered_count > 0 else None
        report["overall_total"] = round(overall_total, 2) if entered_count > 0 else None
        report["overall_percentage"] = overall_pct

    return report


def hash_password(raw_password: str) -> str:
    """Hash a password/PIN using PBKDF2-HMAC-SHA256 with a random salt (stdlib only)."""
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", raw_password.encode("utf-8"), salt.encode("utf-8"), 120000)
    return f"pbkdf2_sha256${salt}${dk.hex()}"


def verify_password(raw_password: str, stored_hash: str) -> bool:
    if not raw_password or not stored_hash:
        return False
    parts = stored_hash.split("$")
    if len(parts) != 3 or parts[0] != "pbkdf2_sha256":
        return hmac.compare_digest(raw_password, stored_hash)
    _, salt, expected_hex = parts
    dk = hashlib.pbkdf2_hmac("sha256", raw_password.encode("utf-8"), salt.encode("utf-8"), 120000)
    return hmac.compare_digest(dk.hex(), expected_hex)


def sync_management_auth_user(cur, member: dict, school_row: dict, default_password: str = "School@123"):
    """Store & sync Management user login details into the central Admin auth_users table (mapped to school domain)."""
    sid = school_row["id"]
    sub_id = member["id"]
    hint = (member.get("email") or "").strip()
    if not hint or hint.lower() == "principal@school":
        base = "principal" if "principal" in (member.get("designation") or "").lower() else (member.get("emp_code") or member.get("full_name") or "mgmt")
        hint = base
    uname = build_domain_username(hint, school_row, f"mgmt{sub_id}")
    mobile = re.sub(r"\D+", "", member.get("phone") or member.get("alt_phone") or "")[:15]
    email = (member.get("email") or "").strip().lower()
    if not email or email == "principal@school":
        email = uname
    dname = (member.get("full_name") or f"Principal — {school_row.get('short_name') or 'School'}")[:160]

    cur.execute(
        "SELECT id, password_hash FROM auth_users WHERE role = 'management' AND school_id = %s AND subject_id = %s LIMIT 1;",
        (sid, sub_id),
    )
    row = cur.fetchone()
    if not row:
        cur.execute(
            "SELECT id, password_hash FROM auth_users WHERE role = 'management' AND school_id = %s AND subject_id IS NULL ORDER BY id ASC LIMIT 1;",
            (sid,),
        )
        row = cur.fetchone()
    if row:
        cur.execute(
            """
            UPDATE auth_users
            SET subject_id = %s, identifier = %s, username = %s, email = %s, mobile = %s,
                display_name = %s, updated_at = CURRENT_TIMESTAMP
            WHERE id = %s;
            """,
            (sub_id, uname, uname, email, mobile, dname, row["id"]),
        )
    else:
        cur.execute(
            """
            INSERT INTO auth_users (role, school_id, subject_id, identifier, username, email, mobile, display_name, password_hash, security_pin, is_active)
            VALUES ('management', %s, %s, %s, %s, %s, %s, %s, %s, '', TRUE)
            ON CONFLICT (role, COALESCE(school_id, 0), LOWER(identifier))
            DO UPDATE SET subject_id = EXCLUDED.subject_id, username = EXCLUDED.username,
                          email = EXCLUDED.email, mobile = EXCLUDED.mobile, display_name = EXCLUDED.display_name,
                          updated_at = CURRENT_TIMESTAMP;
            """,
            (sid, sub_id, uname, uname, email, mobile, dname, hash_password(default_password)),
        )
    return uname


def sync_teacher_auth_user(cur, teacher: dict, school_row: dict):
    """Store & sync Teacher login details into the central Admin auth_users table (mapped to school domain)."""
    sid = school_row["id"]
    sub_id = teacher["id"]
    hint = (teacher.get("email") or "").strip() or (teacher.get("emp_code") or "").strip() or (teacher.get("full_name") or "").strip()
    uname = build_domain_username(hint, school_row, f"teacher{sub_id}")
    mobile = re.sub(r"\D+", "", teacher.get("phone") or teacher.get("alt_phone") or "")[:15]
    email = (teacher.get("email") or "").strip().lower() or uname
    dname = (teacher.get("full_name") or "Teacher")[:160]
    pin_default = (teacher.get("login_pin") or "1234").strip() or "1234"

    cur.execute(
        "SELECT id, password_hash FROM auth_users WHERE role = 'teacher' AND school_id = %s AND subject_id = %s LIMIT 1;",
        (sid, sub_id),
    )
    row = cur.fetchone()
    if row:
        cur.execute(
            """
            UPDATE auth_users
            SET identifier = %s, username = %s, email = %s, mobile = %s,
                display_name = %s, updated_at = CURRENT_TIMESTAMP
            WHERE id = %s;
            """,
            (uname, uname, email, mobile, dname, row["id"]),
        )
    else:
        cur.execute(
            """
            INSERT INTO auth_users (role, school_id, subject_id, identifier, username, email, mobile, display_name, password_hash, security_pin, is_active)
            VALUES ('teacher', %s, %s, %s, %s, %s, %s, %s, %s, %s, TRUE)
            ON CONFLICT (role, COALESCE(school_id, 0), LOWER(identifier))
            DO UPDATE SET subject_id = EXCLUDED.subject_id, username = EXCLUDED.username,
                          email = EXCLUDED.email, mobile = EXCLUDED.mobile, display_name = EXCLUDED.display_name,
                          updated_at = CURRENT_TIMESTAMP;
            """,
            (sid, sub_id, uname, uname, email, mobile, dname, hash_password(pin_default), pin_default),
        )
    return uname


def sync_student_auth_user(cur, student: dict, school_row: dict):
    """Store & sync Student login details into the central Admin auth_users table (username mapped to student email)."""
    sid = school_row["id"]
    sub_id = student["id"]
    dom = extract_school_domain(
        school_row.get("domain_email"),
        school_row.get("slug") or "",
        school_row.get("short_name") or school_row.get("name") or "",
        school_row.get("udise") or "",
    )
    stu_email = (student.get("email") or "").strip().lower()
    if not stu_email:
        first_part = re.sub(r"[^a-z0-9]+", ".", (student.get("full_name") or "student").lower()).strip(".")
        roll_part = re.sub(r"[^a-z0-9]+", "", str(student.get("roll_no") or sub_id).lower())
        stu_email = f"{first_part}.{roll_part}@{dom}"[:160]
        cur.execute("UPDATE students SET email = %s WHERE id = %s;", (stu_email, sub_id))

    parent_mobile = ""
    for col in ("father_phone", "mother_phone", "guardian_phone", "parent_phone", "student_phone"):
        dig = re.sub(r"\D+", "", student.get(col) or "")
        if len(dig) >= 10:
            parent_mobile = dig[-10:]
            break
    parent_email = (student.get("parent_email") or "").strip().lower()
    dname = (student.get("full_name") or "Student")[:160]
    default_pw = re.sub(r"\D+", "", student.get("dob") or "") or parent_mobile or "1234"

    cur.execute(
        "SELECT id FROM auth_users WHERE role = 'student' AND school_id = %s AND subject_id = %s LIMIT 1;",
        (sid, sub_id),
    )
    row = cur.fetchone()
    if row:
        cur.execute(
            """
            UPDATE auth_users
            SET identifier = %s, username = %s, email = %s, mobile = %s, parent_email = %s,
                display_name = %s, is_active = %s, updated_at = CURRENT_TIMESTAMP
            WHERE id = %s;
            """,
            (stu_email, stu_email, stu_email, parent_mobile, parent_email, dname, not bool(student.get("erased")), row["id"]),
        )
    else:
        cur.execute(
            """
            INSERT INTO auth_users (role, school_id, subject_id, identifier, username, email, mobile, parent_email, display_name, password_hash, security_pin, is_active)
            VALUES ('student', %s, %s, %s, %s, %s, %s, %s, %s, %s, '', %s)
            ON CONFLICT (role, COALESCE(school_id, 0), LOWER(identifier))
            DO UPDATE SET subject_id = EXCLUDED.subject_id, username = EXCLUDED.username,
                          email = EXCLUDED.email, mobile = EXCLUDED.mobile, parent_email = EXCLUDED.parent_email,
                          display_name = EXCLUDED.display_name, is_active = EXCLUDED.is_active,
                          updated_at = CURRENT_TIMESTAMP;
            """,
            (sid, sub_id, stu_email, stu_email, stu_email, parent_mobile, parent_email, dname, hash_password(default_pw), not bool(student.get("erased"))),
        )
    return stu_email


def sync_all_school_auth_users(cur, school_id: int):
    cur.execute("SELECT * FROM schools WHERE id = %s;", (school_id,))
    sc = cur.fetchone()
    if not sc:
        return
    cur.execute("SELECT * FROM management_members WHERE school_id = %s ORDER BY id ASC;", (school_id,))
    for m in cur.fetchall():
        sync_management_auth_user(cur, dict(m), dict(sc))
    cur.execute("SELECT * FROM teachers WHERE school_id = %s ORDER BY id ASC;", (school_id,))
    for t in cur.fetchall():
        sync_teacher_auth_user(cur, dict(t), dict(sc))
    cur.execute("SELECT * FROM students WHERE school_id = %s ORDER BY id ASC;", (school_id,))
    for s in cur.fetchall():
        sync_student_auth_user(cur, dict(s), dict(sc))


def seed_default_auth_accounts(cur):
    """Ensure Main Admin and all School Management, Teacher, and Student login accounts are synced in auth_users."""
    cur.execute("SELECT id, username, email, mobile FROM auth_users WHERE role = 'admin' LIMIT 1;")
    adm = cur.fetchone()
    if not adm:
        cur.execute(
            """
            INSERT INTO auth_users (role, school_id, identifier, username, email, mobile, display_name, password_hash, security_pin, is_active)
            VALUES ('admin', NULL, 'admin@shikshalite.in', 'admin', 'admin@shikshalite.in', '9845000001', 'ShikshaLite Main Admin', %s, '2026', TRUE)
            ON CONFLICT (role, COALESCE(school_id, 0), LOWER(identifier)) DO NOTHING;
            """,
            (hash_password("Admin@123"),),
        )
    else:
        sets = []
        if not (adm.get("username") or "").strip():
            sets.append("username = 'admin'")
        if not (adm.get("email") or "").strip():
            sets.append("email = 'admin@shikshalite.in'")
        if not (adm.get("mobile") or "").strip():
            sets.append("mobile = '9845000001'")
        if sets:
            cur.execute(f"UPDATE auth_users SET {', '.join(sets)} WHERE id = %s;", (adm["id"],))

    cur.execute("SELECT * FROM schools ORDER BY id ASC;")
    for sc in cur.fetchall():
        sync_all_school_auth_users(cur, sc["id"])


def _column_exists(cur, table_name: str, column_name: str) -> bool:
    cur.execute(
        """
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = %s
          AND column_name = %s
        LIMIT 1;
        """,
        (table_name, column_name),
    )
    return cur.fetchone() is not None


def _ensure_column(cur, table_name: str, column_name: str, col_def: str):
    """Add column ONLY if missing so rolling deploys never acquire unnecessary AccessExclusiveLocks."""
    if not _column_exists(cur, table_name, column_name):
        cur.execute(f"ALTER TABLE {table_name} ADD COLUMN IF NOT EXISTS {column_name} {col_def};")


def _drop_column_if_exists(cur, table_name: str, column_name: str):
    """Drop legacy column ONLY if it still exists so rolling deploys avoid table locks."""
    if _column_exists(cur, table_name, column_name):
        cur.execute(f"ALTER TABLE {table_name} DROP COLUMN IF EXISTS {column_name};")


def _run_init_db_once(cur):
        cur.execute("""
            CREATE TABLE IF NOT EXISTS students (
                id SERIAL PRIMARY KEY,
                roll_no VARCHAR(10) NOT NULL,
                full_name VARCHAR(120) NOT NULL,
                grade VARCHAR(40) DEFAULT '5-A',
                parent_phone VARCHAR(15) DEFAULT '',
                status VARCHAR(15) DEFAULT 'PRESENT'
            );
        """)
        # Remove caste/category column if present on older databases
        _drop_column_if_exists(cur, "students", "category")
        # Safely add student detail columns without deleting current students
        _ensure_column(cur, "students", "parent_phone", "VARCHAR(15) DEFAULT '';")
        _ensure_column(cur, "students", "admission_date", "VARCHAR(20) DEFAULT '';")
        _ensure_column(cur, "students", "dob", "VARCHAR(10) DEFAULT '';")
        _ensure_column(cur, "students", "address_line1", "VARCHAR(200) DEFAULT ''")
        _ensure_column(cur, "students", "address_line2", "VARCHAR(200) DEFAULT ''")
        _ensure_column(cur, "students", "city", "VARCHAR(80) DEFAULT '';")
        _ensure_column(cur, "students", "state", "VARCHAR(80) DEFAULT '';")
        _ensure_column(cur, "students", "pincode", "VARCHAR(10) DEFAULT '';")
        _ensure_column(cur, "students", "father_name", "VARCHAR(120) DEFAULT '';")
        _ensure_column(cur, "students", "father_phone", "VARCHAR(15) DEFAULT '';")
        _ensure_column(cur, "students", "father_occupation", "VARCHAR(100) DEFAULT '';")
        _ensure_column(cur, "students", "mother_name", "VARCHAR(120) DEFAULT '';")
        _ensure_column(cur, "students", "mother_phone", "VARCHAR(15) DEFAULT '';")
        _ensure_column(cur, "students", "mother_occupation", "VARCHAR(100) DEFAULT '';")
        _ensure_column(cur, "students", "guardian_name", "VARCHAR(120) DEFAULT '';")
        _ensure_column(cur, "students", "guardian_relation", "VARCHAR(60) DEFAULT '';")
        _ensure_column(cur, "students", "guardian_phone", "VARCHAR(15) DEFAULT '';")
        _ensure_column(cur, "students", "commute_mode", "VARCHAR(60) DEFAULT '';")
        _ensure_column(cur, "students", "commute_details", "VARCHAR(240) DEFAULT '';")
        _ensure_column(cur, "students", "grade", "VARCHAR(40) DEFAULT '5-A';")
        _ensure_column(cur, "students", "status", "VARCHAR(15) DEFAULT 'PRESENT';")
        cur.execute("SELECT character_maximum_length FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'students' AND column_name = 'grade';")
        _gcol = cur.fetchone()
        if _gcol and (_gcol.get("character_maximum_length") or 0) < 40:
            cur.execute("ALTER TABLE students ALTER COLUMN grade TYPE VARCHAR(40);")
        pass  # grade default already enforced via column creation
        cur.execute("UPDATE students SET grade = '5-A' WHERE grade IS NULL OR TRIM(grade) = '';")
        cur.execute("UPDATE students SET status = 'HALF-DAY' WHERE UPPER(TRIM(status)) IN ('LATE', 'HALF_DAY', 'HALF DAY');")

        cur.execute("""
            CREATE TABLE IF NOT EXISTS schools (
                id SERIAL PRIMARY KEY,
                name VARCHAR(160) NOT NULL,
                short_name VARCHAR(80) NOT NULL,
                udise VARCHAR(11) UNIQUE NOT NULL,
                school_type VARCHAR(20) NOT NULL DEFAULT 'GOVERNMENT',
                address VARCHAR(240) NOT NULL DEFAULT ''
            );
        """)
        _ensure_column(cur, "schools", "slug", "VARCHAR(100) DEFAULT '';")
        _ensure_column(cur, "schools", "branch", "VARCHAR(120) DEFAULT '';")
        _ensure_column(cur, "schools", "domain_email", "VARCHAR(160) DEFAULT '';")
        _ensure_column(cur, "schools", "logo_url", "VARCHAR(500) DEFAULT '';")
        _ensure_column(cur, "schools", "primary_color", "VARCHAR(20) DEFAULT '#4f46e5';")
        _ensure_column(cur, "schools", "welcome_message", "VARCHAR(240) DEFAULT '';")
        _ensure_column(cur, "schools", "login_urls", "JSONB;")
        _ensure_column(cur, "schools", "status", "VARCHAR(20) DEFAULT 'ACTIVE';")
        _ensure_column(cur, "schools", "is_default", "BOOLEAN DEFAULT FALSE;")
        _ensure_column(cur, "schools", "feature_access", "JSONB;")
        _ensure_column(cur, "schools", "ui_preferences", "JSONB;")
        _ensure_column(cur, "schools", "education_level", "VARCHAR(30) DEFAULT 'K10_SCHOOL'")
        _ensure_column(cur, "schools", "created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP;")

        cur.execute("SELECT COUNT(*) AS cnt FROM schools;")
        if cur.fetchone()["cnt"] == 0:
            for idx, (name, short_name, udise, school_type, address, branch, dom_email) in enumerate(BUILTIN_SCHOOLS):
                b_slug = make_school_slug(short_name, udise)
                cur.execute(
                    """
                    INSERT INTO schools (name, short_name, udise, school_type, address, branch, domain_email, slug, login_urls, status, is_default, feature_access)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'ACTIVE', %s, %s)
                    ON CONFLICT (udise) DO NOTHING;
                    """,
                    (
                        name, short_name, udise, school_type, address, branch, dom_email,
                        b_slug, Json(build_school_login_urls(b_slug)),
                        idx == 0,
                        Json(DEFAULT_SCHOOL_FEATURE_ACCESS),
                    ),
                )
        cur.execute("UPDATE schools SET branch = 'Indiranagar Branch', domain_email = 'office@ghps-indiranagar.shikshalite.in' WHERE udise = '29200104502' AND (domain_email IS NULL OR TRIM(domain_email) = '');")
        cur.execute("UPDATE schools SET branch = 'KR Puram Branch', domain_email = 'office@vidyajyoti.shikshalite.in' WHERE udise = '29200108814' AND (domain_email IS NULL OR TRIM(domain_email) = '');")
        cur.execute("SELECT id, slug, short_name, name, school_type, udise, domain_email, branch, primary_color, welcome_message, login_urls FROM schools ORDER BY id ASC;")
        seen_slugs = set()
        for sc_row in cur.fetchall():
            raw_slug = make_school_slug(sc_row.get("slug") or sc_row.get("short_name") or sc_row.get("name") or "", sc_row.get("udise") or "")
            final_slug = raw_slug
            suf = 2
            while final_slug.lower() in seen_slugs or final_slug in RESERVED_SLUGS:
                final_slug = f"{raw_slug[:54]}-{suf}"
                suf += 1
            seen_slugs.add(final_slug.lower())
            expected_urls = build_school_login_urls(final_slug)
            if final_slug != (sc_row.get("slug") or "") or sc_row.get("login_urls") != expected_urls:
                cur.execute(
                    "UPDATE schools SET slug = %s, login_urls = %s WHERE id = %s;",
                    (final_slug, Json(expected_urls), sc_row["id"]),
                )
            if not (sc_row.get("domain_email") or "").strip():
                dom = extract_school_domain("", final_slug, sc_row.get("short_name") or "", sc_row.get("udise") or "")
                cur.execute("UPDATE schools SET domain_email = %s WHERE id = %s;", (f"office@{dom}", sc_row["id"]))
            if not (sc_row.get("branch") or "").strip():
                cur.execute("UPDATE schools SET branch = 'Main Campus' WHERE id = %s;", (sc_row["id"],))
            if not (sc_row.get("primary_color") or "").strip():
                def_col = "#059669" if sc_row.get("school_type") == "GOVERNMENT" else "#4f46e5"
                cur.execute("UPDATE schools SET primary_color = %s WHERE id = %s;", (def_col, sc_row["id"]))
            if not (sc_row.get("welcome_message") or "").strip():
                cur.execute(
                    "UPDATE schools SET welcome_message = %s WHERE id = %s;",
                    (f"Welcome to {sc_row.get('short_name') or sc_row.get('name')}", sc_row["id"]),
                )
        cur.execute("CREATE UNIQUE INDEX IF NOT EXISTS schools_slug_uq ON schools (LOWER(slug));")
        cur.execute("UPDATE schools SET feature_access = %s WHERE feature_access IS NULL;", (Json(DEFAULT_SCHOOL_FEATURE_ACCESS),))
        cur.execute("UPDATE schools SET ui_preferences = %s WHERE ui_preferences IS NULL;", (Json(DEFAULT_UI_PREFERENCES),))
        cur.execute("UPDATE schools SET status = 'ACTIVE' WHERE status IS NULL OR TRIM(status) = '';")
        cur.execute("SELECT COUNT(*) AS cnt FROM schools WHERE COALESCE(is_default, FALSE) = TRUE;")
        if cur.fetchone()["cnt"] == 0:
            cur.execute("UPDATE schools SET is_default = TRUE WHERE id = (SELECT id FROM schools ORDER BY id ASC LIMIT 1);")

        _ensure_column(cur, "students", "school_id", "INTEGER REFERENCES schools(id);")
        _ensure_column(cur, "students", "parent_name", "VARCHAR(120);")
        _ensure_column(cur, "students", "remarks", "TEXT;")
        _ensure_column(cur, "students", "co_scholastic", "JSONB;")
        _ensure_column(cur, "students", "fee", "JSONB;")
        _ensure_column(cur, "students", "parakh_voices", "JSONB;")
        _ensure_column(cur, "students", "dpdp_consent", "JSONB;")
        _ensure_column(cur, "students", "erased", "BOOLEAN DEFAULT FALSE;")
        _ensure_column(cur, "students", "erased_at", "VARCHAR(40) DEFAULT '';")

        _ensure_column(cur, "schools", "upi_id", "VARCHAR(120) DEFAULT '';")
        _ensure_column(cur, "schools", "upi_payee_name", "VARCHAR(120) DEFAULT '';")
        _ensure_column(cur, "schools", "role_permissions", "JSONB;")
        cur.execute(
            "UPDATE schools SET upi_id = 'ghps.indiranagar@sbi', upi_payee_name = short_name "
            "WHERE udise = '29200104502' AND (upi_id IS NULL OR TRIM(upi_id) = '');"
        )
        cur.execute(
            "UPDATE schools SET upi_id = 'vidyajyoti.lfp@sbi', upi_payee_name = short_name "
            "WHERE udise = '29200108814' AND (upi_id IS NULL OR TRIM(upi_id) = '');"
        )
        default_id = default_school_id(cur)
        if default_id is not None:
            cur.execute("UPDATE students SET school_id = %s WHERE school_id IS NULL;", (default_id,))

        # Roll numbers are unique per (school, class/section)
        cur.execute("SELECT 1 FROM pg_constraint WHERE conname = 'students_roll_no_key' LIMIT 1;")
        if cur.fetchone():
            cur.execute("ALTER TABLE students DROP CONSTRAINT IF EXISTS students_roll_no_key;")
        cur.execute("DROP INDEX IF EXISTS students_school_roll_uq;")
        cur.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS students_school_grade_roll_uq "
            "ON students (school_id, grade, roll_no);"
        )

        # Classes 1 to 10 (School), 11-12 (1st/2nd PUC), 13-20 (Degree Semesters 1-8)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS classes (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade_num INTEGER NOT NULL CHECK (grade_num BETWEEN 1 AND 20),
                section VARCHAR(30) NOT NULL DEFAULT 'A',
                label VARCHAR(60) NOT NULL,
                UNIQUE (school_id, grade_num, section)
            );
        """)
        # Safely widen legacy grade_num check (1..10 -> 1..20) and label length for PU/Degree cohorts
        cur.execute("""
            SELECT pg_get_constraintdef(oid) AS def
            FROM pg_constraint
            WHERE conname = 'classes_grade_num_check'
            LIMIT 1;
        """)
        _cg_chk = cur.fetchone()
        if _cg_chk and "20" not in str(_cg_chk.get("def") or ""):
            cur.execute("ALTER TABLE classes DROP CONSTRAINT IF EXISTS classes_grade_num_check;")
            cur.execute("ALTER TABLE classes ADD CONSTRAINT classes_grade_num_check CHECK (grade_num BETWEEN 1 AND 20);")
        cur.execute("SELECT character_maximum_length FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'classes' AND column_name = 'label';")
        _clbl = cur.fetchone()
        if _clbl and (_clbl.get("character_maximum_length") or 0) < 60:
            cur.execute("ALTER TABLE classes ALTER COLUMN label TYPE VARCHAR(60);")
        _ensure_column(cur, "classes", "program_level", "VARCHAR(20) DEFAULT 'SCHOOL'")
        _ensure_column(cur, "classes", "stream", "VARCHAR(60) DEFAULT ''")
        _ensure_column(cur, "classes", "combination", "VARCHAR(80) DEFAULT ''")
        _ensure_column(cur, "classes", "semester_no", "INTEGER DEFAULT 0")

        # User-defined tests per school & class
        cur.execute("""
            CREATE TABLE IF NOT EXISTS tests (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(40) NOT NULL DEFAULT '5-A',
                name VARCHAR(120) NOT NULL,
                test_date VARCHAR(30) NOT NULL DEFAULT '',
                UNIQUE (school_id, grade, name)
            );
        """)

        # User-defined subjects per school & class / PU stream / Degree semester
        cur.execute("""
            CREATE TABLE IF NOT EXISTS subjects (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(60) NOT NULL DEFAULT '5-A',
                name VARCHAR(120) NOT NULL,
                default_total_marks NUMERIC(7,2) NOT NULL DEFAULT 100,
                UNIQUE (school_id, grade, name)
            );
        """)
        _ensure_column(cur, "subjects", "subject_code", "VARCHAR(30) DEFAULT ''")
        _ensure_column(cur, "subjects", "subject_type", "VARCHAR(30) DEFAULT 'CORE'")
        _ensure_column(cur, "subjects", "credits", "NUMERIC(4,1) DEFAULT 0")
        _ensure_column(cur, "subjects", "internal_max", "NUMERIC(6,2) DEFAULT 0")
        _ensure_column(cur, "subjects", "external_max", "NUMERIC(6,2) DEFAULT 100")
        _ensure_column(cur, "subjects", "stream", "VARCHAR(60) DEFAULT ''")

        # Marks per student, test, and subject (supports K-10 single score and PU/Degree Internal + External split)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS student_marks (
                id SERIAL PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
                test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
                subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
                obtained_marks NUMERIC(7,2) NOT NULL DEFAULT 0,
                total_marks NUMERIC(7,2) NOT NULL DEFAULT 100,
                UNIQUE (student_id, test_id, subject_id)
            );
        """)
        _ensure_column(cur, "student_marks", "internal_marks", "NUMERIC(7,2)")
        _ensure_column(cur, "student_marks", "external_marks", "NUMERIC(7,2)")

        # Individual remarks per student & test
        cur.execute("""
            CREATE TABLE IF NOT EXISTS student_test_remarks (
                id SERIAL PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
                test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
                remark TEXT NOT NULL DEFAULT '',
                UNIQUE (student_id, test_id)
            );
        """)

        # Class Diary & Assignments per school and class
        cur.execute("""
            CREATE TABLE IF NOT EXISTS diary_entries (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(40) NOT NULL DEFAULT '5-A',
                entry_type VARCHAR(20) NOT NULL DEFAULT 'ASSIGNMENT',
                subject VARCHAR(100) NOT NULL DEFAULT 'General',
                title VARCHAR(160) NOT NULL,
                details TEXT NOT NULL DEFAULT '',
                due_date VARCHAR(30) NOT NULL DEFAULT '',
                done BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        # Notice Board & Announcements per school and class
        cur.execute("""
            CREATE TABLE IF NOT EXISTS notices (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(40) NOT NULL DEFAULT '5-A',
                category VARCHAR(30) NOT NULL DEFAULT 'ANNOUNCEMENT',
                title VARCHAR(160) NOT NULL,
                body TEXT NOT NULL DEFAULT '',
                notice_date VARCHAR(30) NOT NULL DEFAULT '',
                pinned BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        _ensure_column(cur, "notices", "publish_at", "VARCHAR(30) DEFAULT '';")
        _ensure_column(cur, "notices", "expires_at", "VARCHAR(30) DEFAULT '';")

        # School-defined fee structure components (for both Government and Private schools)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS fee_structures (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(40) NOT NULL DEFAULT 'ALL',
                name VARCHAR(120) NOT NULL,
                amount NUMERIC(10,2) NOT NULL DEFAULT 0,
                frequency VARCHAR(30) NOT NULL DEFAULT 'MONTHLY',
                mandatory BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (school_id, grade, name)
            );
        """)

        # 1. 4-Voice PARAKH HPC 10-Second Micro-Logs
        cur.execute("""
            CREATE TABLE IF NOT EXISTS hpc_micro_logs (
                id SERIAL PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(40) NOT NULL DEFAULT '5-A',
                voice VARCHAR(20) NOT NULL DEFAULT 'TEACHER',
                domain VARCHAR(60) NOT NULL DEFAULT 'Cognitive',
                level VARCHAR(30) NOT NULL DEFAULT 'Proficient',
                tag VARCHAR(100) NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                logged_date VARCHAR(20) NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        # 2. Daily Attendance History (for Supportive Attendance Drop-Off Alerts & Attendance Reports — grade removed)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS attendance_history (
                id SERIAL PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                att_date VARCHAR(20) NOT NULL,
                status VARCHAR(15) NOT NULL DEFAULT 'PRESENT',
                UNIQUE (student_id, att_date)
            );
        """)
        _drop_column_if_exists(cur, "attendance_history", "grade")

        # 3. 1-Click Official Certificates with QR Verification
        cur.execute("""
            CREATE TABLE IF NOT EXISTS certificates (
                id SERIAL PRIMARY KEY,
                serial_no VARCHAR(50) UNIQUE NOT NULL,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
                cert_type VARCHAR(30) NOT NULL,
                student_name VARCHAR(120) NOT NULL,
                roll_no VARCHAR(10) NOT NULL DEFAULT '',
                grade VARCHAR(40) NOT NULL DEFAULT '5-A',
                issued_date VARCHAR(20) NOT NULL,
                payload JSONB,
                status VARCHAR(20) NOT NULL DEFAULT 'VALID',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        # 4. 1-Tap PTM Slot Scheduler
        cur.execute("""
            CREATE TABLE IF NOT EXISTS ptm_slots (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(40) NOT NULL DEFAULT '5-A',
                student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
                ptm_date VARCHAR(20) NOT NULL,
                start_time VARCHAR(20) NOT NULL,
                end_time VARCHAR(20) NOT NULL,
                room VARCHAR(60) NOT NULL DEFAULT '',
                status VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED',
                UNIQUE (school_id, grade, student_id, ptm_date)
            );
        """)

        # 5. DPDP Consent & Erasure Audit Trail
        cur.execute("""
            CREATE TABLE IF NOT EXISTS dpdp_audit_logs (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
                action VARCHAR(40) NOT NULL,
                actor VARCHAR(80) NOT NULL DEFAULT 'School Management',
                summary TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        # 6. Teachers & Daily Teacher Attendance (Management Space)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS teachers (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                emp_code VARCHAR(20) NOT NULL DEFAULT '',
                full_name VARCHAR(120) NOT NULL,
                subject VARCHAR(100) NOT NULL DEFAULT '',
                assigned_classes VARCHAR(120) NOT NULL DEFAULT '',
                phone VARCHAR(20) NOT NULL DEFAULT '',
                status VARCHAR(20) NOT NULL DEFAULT 'PRESENT',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS teacher_attendance_history (
                id SERIAL PRIMARY KEY,
                teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                att_date VARCHAR(20) NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'PRESENT',
                note VARCHAR(240) NOT NULL DEFAULT '',
                UNIQUE (teacher_id, att_date)
            );
        """)

        # 7. Confidential Post-Exam Teacher Reviews (Students submit; ONLY Management can view)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS teacher_reviews (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(40) NOT NULL DEFAULT '5-A',
                test_id INTEGER REFERENCES tests(id) ON DELETE SET NULL,
                test_name VARCHAR(120) NOT NULL DEFAULT '',
                teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
                student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
                student_name VARCHAR(120) NOT NULL DEFAULT '',
                is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
                rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
                feedback TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        cur.execute("SELECT is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'teacher_reviews' AND column_name = 'teacher_id';")
        _trcol = cur.fetchone()
        if _trcol and str(_trcol.get("is_nullable") or "").upper() == "NO":
            cur.execute("ALTER TABLE teacher_reviews ALTER COLUMN teacher_id DROP NOT NULL;")
        cur.execute("DROP INDEX IF EXISTS teacher_reviews_unique_stu_exam_teacher;")
        cur.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS teacher_reviews_unique_stu_exam_teacher "
            "ON teacher_reviews (school_id, grade, COALESCE(test_id, 0), COALESCE(teacher_id, 0), COALESCE(student_id, 0));"
        )

        # 8. Auto-Synced Class WhatsApp Groups (Teachers + Students/Parents)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS whatsapp_groups (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(40) NOT NULL DEFAULT '5-A',
                group_name VARCHAR(160) NOT NULL DEFAULT '',
                invite_link VARCHAR(300) NOT NULL DEFAULT '',
                auto_remind_enabled BOOLEAN NOT NULL DEFAULT TRUE,
                webhook_url VARCHAR(300) NOT NULL DEFAULT '',
                teacher_count INTEGER NOT NULL DEFAULT 0,
                student_count INTEGER NOT NULL DEFAULT 0,
                last_synced_at VARCHAR(40) NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (school_id, grade)
            );
        """)

        # 9. Academic Calendar Events & Exams (Management writes; Students read-only)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS calendar_events (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                grade VARCHAR(40) NOT NULL DEFAULT 'ALL',
                event_type VARCHAR(30) NOT NULL DEFAULT 'EVENT',
                title VARCHAR(180) NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                event_date VARCHAR(20) NOT NULL,
                event_time VARCHAR(20) NOT NULL DEFAULT '',
                end_time VARCHAR(20) NOT NULL DEFAULT '',
                venue VARCHAR(140) NOT NULL DEFAULT '',
                remind_days_before INTEGER NOT NULL DEFAULT 1,
                whatsapp_group_id INTEGER REFERENCES whatsapp_groups(id) ON DELETE SET NULL,
                reminder_sent_at VARCHAR(40) NOT NULL DEFAULT '',
                reminder_count INTEGER NOT NULL DEFAULT 0,
                created_by VARCHAR(80) NOT NULL DEFAULT 'School Management',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        # 10. Calendar WhatsApp Reminder Dispatch Log
        cur.execute("""
            CREATE TABLE IF NOT EXISTS calendar_reminders (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                event_id INTEGER REFERENCES calendar_events(id) ON DELETE CASCADE,
                whatsapp_group_id INTEGER REFERENCES whatsapp_groups(id) ON DELETE SET NULL,
                grade VARCHAR(40) NOT NULL DEFAULT 'ALL',
                message_text TEXT NOT NULL DEFAULT '',
                recipient_count INTEGER NOT NULL DEFAULT 0,
                delivery_status VARCHAR(80) NOT NULL DEFAULT 'MANUAL_READY',
                sent_by VARCHAR(80) NOT NULL DEFAULT 'School Management',
                sent_at VARCHAR(40) NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        _ensure_column(cur, "teachers", "login_pin", "VARCHAR(20) DEFAULT '1234';")
        cur.execute("UPDATE teachers SET login_pin = '1234' WHERE login_pin IS NULL OR TRIM(login_pin) = '';")
        _ensure_column(cur, "teachers", "primary_class_section", "VARCHAR(40) DEFAULT '';")
        _ensure_column(cur, "teachers", "is_primary_teacher", "BOOLEAN DEFAULT FALSE;")
        _ensure_column(cur, "teachers", "is_subject_teacher", "BOOLEAN DEFAULT TRUE")
        _ensure_column(cur, "teachers", "is_sub_coordinator", "BOOLEAN DEFAULT FALSE")
        _ensure_column(cur, "teachers", "experience_years", "VARCHAR(30) DEFAULT '';")
        _ensure_column(cur, "teachers", "education", "VARCHAR(160) DEFAULT '';")
        _ensure_column(cur, "teachers", "email", "VARCHAR(140) DEFAULT '';")
        _ensure_column(cur, "teachers", "alt_phone", "VARCHAR(20) DEFAULT '';")
        _ensure_column(cur, "teachers", "dob", "VARCHAR(10) DEFAULT '';")
        _ensure_column(cur, "teachers", "joining_date", "VARCHAR(20) DEFAULT '';")
        _ensure_column(cur, "teachers", "address", "TEXT DEFAULT '';")
        _ensure_column(cur, "teachers", "emergency_contact", "VARCHAR(120) DEFAULT '';")
        _ensure_column(cur, "teachers", "photo_data", "TEXT DEFAULT '';")

        _ensure_column(cur, "students", "photo_data", "TEXT DEFAULT '';")
        _ensure_column(cur, "students", "student_phone", "VARCHAR(15) DEFAULT '';")
        _ensure_column(cur, "students", "email", "VARCHAR(160) DEFAULT '';")
        _ensure_column(cur, "students", "parent_email", "VARCHAR(160) DEFAULT '';")

        # Management Details table (Admin & Management only)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS management_members (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                emp_code VARCHAR(25) NOT NULL DEFAULT '',
                full_name VARCHAR(120) NOT NULL,
                designation VARCHAR(80) NOT NULL DEFAULT 'Principal',
                email VARCHAR(140) NOT NULL DEFAULT '',
                phone VARCHAR(20) NOT NULL DEFAULT '',
                alt_phone VARCHAR(20) NOT NULL DEFAULT '',
                education VARCHAR(160) NOT NULL DEFAULT '',
                experience_years VARCHAR(30) NOT NULL DEFAULT '',
                joining_date VARCHAR(20) NOT NULL DEFAULT '',
                dob VARCHAR(10) NOT NULL DEFAULT '',
                address TEXT NOT NULL DEFAULT '',
                emergency_contact VARCHAR(120) NOT NULL DEFAULT '',
                photo_data TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        # 11. Role-Based Authentication Accounts & Sessions (Admin, Management, Teacher, Student)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS auth_users (
                id SERIAL PRIMARY KEY,
                role VARCHAR(20) NOT NULL,
                school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
                identifier VARCHAR(160) NOT NULL,
                display_name VARCHAR(160) NOT NULL DEFAULT '',
                password_hash TEXT NOT NULL,
                security_pin VARCHAR(20) NOT NULL DEFAULT '',
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        cur.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS auth_users_role_school_ident_uq "
            "ON auth_users (role, COALESCE(school_id, 0), LOWER(identifier));"
        )
        _ensure_column(cur, "auth_users", "subject_id", "INTEGER;")
        _ensure_column(cur, "auth_users", "username", "VARCHAR(160) DEFAULT '';")
        _ensure_column(cur, "auth_users", "email", "VARCHAR(160) DEFAULT '';")
        _ensure_column(cur, "auth_users", "mobile", "VARCHAR(20) DEFAULT '';")
        _ensure_column(cur, "auth_users", "parent_email", "VARCHAR(160) DEFAULT '';")
        _ensure_column(cur, "auth_users", "updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP;")
        _ensure_column(cur, "auth_users", "last_login_at", "TIMESTAMP;")

        cur.execute("""
            CREATE TABLE IF NOT EXISTS password_reset_tokens (
                id SERIAL PRIMARY KEY,
                auth_user_id INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
                role VARCHAR(20) NOT NULL,
                contact_used VARCHAR(160) NOT NULL DEFAULT '',
                otp_code VARCHAR(12) NOT NULL,
                reset_token VARCHAR(96) UNIQUE NOT NULL,
                expires_at TIMESTAMP NOT NULL,
                used BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS auth_sessions (
                token VARCHAR(96) PRIMARY KEY,
                role VARCHAR(20) NOT NULL,
                school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
                subject_id INTEGER,
                display_name VARCHAR(160) NOT NULL DEFAULT '',
                meta JSONB,
                expires_at TIMESTAMP NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        # 12. Teacher & Student Activity Log Status (Admin & Management Only)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS activity_logs (
                id SERIAL PRIMARY KEY,
                school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
                actor_role VARCHAR(20) NOT NULL,
                actor_id INTEGER,
                actor_name VARCHAR(160) NOT NULL DEFAULT '',
                action_type VARCHAR(20) NOT NULL,
                module VARCHAR(60) NOT NULL DEFAULT '',
                grade VARCHAR(40) NOT NULL DEFAULT '',
                target_name VARCHAR(160) NOT NULL DEFAULT '',
                description TEXT NOT NULL DEFAULT '',
                logged_date VARCHAR(20) NOT NULL DEFAULT '',
                logged_time VARCHAR(20) NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        cur.execute(
            "CREATE INDEX IF NOT EXISTS activity_logs_school_created_idx "
            "ON activity_logs (school_id, created_at DESC);"
        )

        # 13. Hierarchical School Leave Management (Student -> Teacher -> Management -> Admin)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS leave_requests (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                applicant_role VARCHAR(20) NOT NULL,
                applicant_id INTEGER,
                applicant_name VARCHAR(160) NOT NULL DEFAULT '',
                applicant_designation VARCHAR(80) NOT NULL DEFAULT '',
                grade VARCHAR(40) NOT NULL DEFAULT '',
                leave_type VARCHAR(40) NOT NULL DEFAULT 'CASUAL',
                start_date VARCHAR(20) NOT NULL,
                end_date VARCHAR(20) NOT NULL,
                total_days NUMERIC(4,1) NOT NULL DEFAULT 1,
                reason TEXT NOT NULL DEFAULT '',
                substitute_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
                substitute_teacher_name VARCHAR(120) NOT NULL DEFAULT '',
                handover_to VARCHAR(120) NOT NULL DEFAULT '',
                attachment_note VARCHAR(240) NOT NULL DEFAULT '',
                approval_stage VARCHAR(30) NOT NULL DEFAULT 'L1_TEACHER',
                requires_l2 BOOLEAN NOT NULL DEFAULT FALSE,
                status VARCHAR(25) NOT NULL DEFAULT 'PENDING',
                l1_reviewer_role VARCHAR(20) NOT NULL DEFAULT '',
                l1_reviewer_name VARCHAR(160) NOT NULL DEFAULT '',
                l1_action VARCHAR(20) NOT NULL DEFAULT '',
                l1_remarks TEXT NOT NULL DEFAULT '',
                l1_at VARCHAR(40) NOT NULL DEFAULT '',
                final_reviewer_role VARCHAR(20) NOT NULL DEFAULT '',
                final_reviewer_name VARCHAR(160) NOT NULL DEFAULT '',
                final_remarks TEXT NOT NULL DEFAULT '',
                final_at VARCHAR(40) NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        _ensure_column(cur, "leave_requests", "applicant_designation", "VARCHAR(80) NOT NULL DEFAULT ''")
        _ensure_column(cur, "leave_requests", "l2_reviewer_role", "VARCHAR(30) NOT NULL DEFAULT ''")
        _ensure_column(cur, "leave_requests", "l2_reviewer_name", "VARCHAR(160) NOT NULL DEFAULT ''")
        _ensure_column(cur, "leave_requests", "l2_action", "VARCHAR(30) NOT NULL DEFAULT ''")
        _ensure_column(cur, "leave_requests", "l2_remarks", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(cur, "leave_requests", "l2_at", "VARCHAR(40) NOT NULL DEFAULT ''")
        cur.execute(
            "CREATE INDEX IF NOT EXISTS leave_requests_school_status_idx "
            "ON leave_requests (school_id, status, created_at DESC);"
        )

        # 14. Teacher Weekly Schedule / Timetable (Mon-Sat periods)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS teacher_schedules (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
                day_of_week VARCHAR(15) NOT NULL,
                period_no INTEGER NOT NULL DEFAULT 1,
                start_time VARCHAR(15) NOT NULL DEFAULT '',
                end_time VARCHAR(15) NOT NULL DEFAULT '',
                grade VARCHAR(40) NOT NULL DEFAULT '',
                subject VARCHAR(100) NOT NULL DEFAULT '',
                room VARCHAR(60) NOT NULL DEFAULT '',
                slot_type VARCHAR(20) NOT NULL DEFAULT 'CLASS',
                notes VARCHAR(240) NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (school_id, teacher_id, day_of_week, period_no)
            );
        """)
        _ensure_column(cur, "teacher_schedules", "updated_by_role", "VARCHAR(20) NOT NULL DEFAULT 'system';")
        _ensure_column(cur, "teacher_schedules", "updated_by_name", "VARCHAR(160) NOT NULL DEFAULT '';")
        cur.execute(
            "CREATE INDEX IF NOT EXISTS teacher_schedules_school_teacher_idx "
            "ON teacher_schedules (school_id, teacher_id, day_of_week, period_no);"
        )

        # 14b. PU & Degree College Student Academic Records (Electives, Mentors, Projects, Internships, Placements, Hall Tickets)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS college_academic_records (
                id SERIAL PRIMARY KEY,
                school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
                student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
                grade VARCHAR(60) NOT NULL DEFAULT '',
                program_level VARCHAR(20) NOT NULL DEFAULT 'PU',
                stream VARCHAR(60) NOT NULL DEFAULT '',
                combination VARCHAR(80) NOT NULL DEFAULT '',
                semester_no INTEGER NOT NULL DEFAULT 0,
                second_language VARCHAR(60) NOT NULL DEFAULT '',
                open_elective VARCHAR(120) NOT NULL DEFAULT '',
                skill_course VARCHAR(120) NOT NULL DEFAULT '',
                mentor_name VARCHAR(120) NOT NULL DEFAULT '',
                project_title VARCHAR(200) NOT NULL DEFAULT '',
                internship_org VARCHAR(160) NOT NULL DEFAULT '',
                exam_prep_track VARCHAR(80) NOT NULL DEFAULT '',
                placement_status VARCHAR(40) NOT NULL DEFAULT 'NOT_APPLICABLE',
                hall_ticket_status VARCHAR(30) NOT NULL DEFAULT 'AUTO',
                remarks TEXT NOT NULL DEFAULT '',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (student_id, grade)
            );
        """)
        cur.execute(
            "CREATE INDEX IF NOT EXISTS college_records_school_grade_idx "
            "ON college_academic_records (school_id, grade);"
        )

        # Auto-detect & align existing PU / Degree / Composite institutions BEFORE syncing class structure
        cur.execute("SELECT id, name, short_name, education_level, feature_access FROM schools;")
        for _sc in cur.fetchall():
            _cur_el = str(_sc.get("education_level") or "K10_SCHOOL").strip().upper()
            _fa = normalize_feature_access(_sc.get("feature_access"))
            _inferred = infer_education_level(
                _sc.get("name") or "",
                _sc.get("short_name") or "",
                explicit_level=_cur_el,
                feature_access=_fa,
                allow_explicit_k10=False,
            )
            _changed = False
            if _inferred != _cur_el:
                _cur_el = _inferred
                _changed = True
            if _cur_el in ("PU_COLLEGE", "DEGREE_COLLEGE", "COMPOSITE") and not any(_fa["modules"].get(k) for k in COLLEGE_FEATURE_KEYS):
                _def_fa = _default_feature_access_for_level(_cur_el)
                for _ck in COLLEGE_FEATURE_KEYS:
                    _fa["modules"][_ck] = _def_fa["modules"][_ck]
                _changed = True
            if _changed:
                cur.execute(
                    "UPDATE schools SET education_level = %s, feature_access = %s WHERE id = %s;",
                    (_cur_el, Json(_fa), _sc["id"]),
                )

        # Sync class/section structure per institution type (without re-seeding deleted exams or calendar events)
        cur.execute("SELECT id, short_name, school_type, education_level FROM schools;")
        for school in cur.fetchall():
            ed_lvl = (school.get("education_level") or "K10_SCHOOL").upper()
            sync_classes_for_education_level(cur, school["id"], ed_lvl)
            seed_default_fee_structure(cur, school["id"], school.get("school_type") or "GOVERNMENT")
            ensure_and_sync_whatsapp_group(cur, school["id"], "ALL")
            cur.execute("SELECT label FROM classes WHERE school_id = %s ORDER BY grade_num ASC, section ASC LIMIT 1;", (school["id"],))
            _first_cls = cur.fetchone()
            if _first_cls:
                ensure_and_sync_whatsapp_group(cur, school["id"], _first_cls["label"])

        # 15. Real-Time Sync Event Log (for SSE catch-up across devices & deployments)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS realtime_events (
                id SERIAL PRIMARY KEY,
                school_id INTEGER,
                domain VARCHAR(40) NOT NULL DEFAULT 'general',
                method VARCHAR(10) NOT NULL DEFAULT 'PATCH',
                path VARCHAR(200) NOT NULL DEFAULT '',
                actor_role VARCHAR(20) NOT NULL DEFAULT 'system',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        seed_default_auth_accounts(cur)


@app.on_event("startup")
def init_db():
    """
    Idempotent startup schema & seed initialization with:
      1. PostgreSQL session advisory lock (prevents concurrent worker DDL races)
      2. Lock-free column introspection (avoids AccessExclusiveLock on existing tables)
      3. Automatic retry with backoff on DeadlockDetected / LockNotAvailable / Neon cold-start wakeup
    """
    max_attempts = 6
    last_err = None
    for attempt in range(1, max_attempts + 1):
        conn = None
        cur = None
        lock_acquired = False
        try:
            conn = get_conn()
            cur = conn.cursor()
            cur.execute("SET lock_timeout = '8s';")
            cur.execute("SELECT pg_advisory_lock(88421099);")
            lock_acquired = True
            _run_init_db_once(cur)
            conn.commit()
            return
        except (
            psycopg2.errors.DeadlockDetected,
            psycopg2.errors.LockNotAvailable,
            psycopg2.OperationalError,
        ) as exc:
            last_err = exc
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass
            if attempt < max_attempts:
                time.sleep(0.6 * attempt)
                continue
            raise
        finally:
            if cur is not None and lock_acquired:
                try:
                    cur.execute("SELECT pg_advisory_unlock(88421099);")
                    if conn is not None:
                        conn.commit()
                except Exception:
                    pass
            if cur is not None:
                try:
                    cur.close()
                except Exception:
                    pass
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
    if last_err is not None:
        raise last_err

# ---------- Pydantic Models ----------

class StudentCreate(BaseModel):
    roll_no: str
    full_name: str
    grade: str = "5-A"
    parent_phone: str = ""
    parent_name: Optional[str] = None
    school_id: Optional[int] = None
    admission_date: Optional[str] = ""
    dob: Optional[str] = ""
    address_line1: Optional[str] = ""
    address_line2: Optional[str] = ""
    city: Optional[str] = ""
    state: Optional[str] = ""
    pincode: Optional[str] = ""
    father_name: Optional[str] = ""
    father_phone: Optional[str] = ""
    father_occupation: Optional[str] = ""
    mother_name: Optional[str] = ""
    mother_phone: Optional[str] = ""
    mother_occupation: Optional[str] = ""
    guardian_name: Optional[str] = ""
    guardian_relation: Optional[str] = ""
    guardian_phone: Optional[str] = ""
    student_phone: Optional[str] = ""
    email: Optional[str] = ""
    parent_email: Optional[str] = ""
    commute_mode: Optional[str] = ""
    commute_details: Optional[str] = ""


class StudentUpdate(BaseModel):
    roll_no: Optional[str] = None
    full_name: Optional[str] = None
    grade: Optional[str] = None
    parent_phone: Optional[str] = None
    parent_name: Optional[str] = None
    status: Optional[str] = None
    remarks: Optional[str] = None
    co_scholastic: Optional[dict] = None
    fee: Optional[dict] = None
    admission_date: Optional[str] = None
    dob: Optional[str] = None
    address_line1: Optional[str] = None
    address_line2: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[str] = None
    father_name: Optional[str] = None
    father_phone: Optional[str] = None
    father_occupation: Optional[str] = None
    mother_name: Optional[str] = None
    mother_phone: Optional[str] = None
    mother_occupation: Optional[str] = None
    guardian_name: Optional[str] = None
    guardian_relation: Optional[str] = None
    guardian_phone: Optional[str] = None
    student_phone: Optional[str] = None
    email: Optional[str] = None
    parent_email: Optional[str] = None
    commute_mode: Optional[str] = None
    commute_details: Optional[str] = None


class ProfileUpdate(BaseModel):
    parent_name: Optional[str] = None
    remarks: Optional[str] = None
    co_scholastic: Optional[dict] = None
    fee: Optional[dict] = None


class AttendanceUpdate(BaseModel):
    status: str  # PRESENT, ABSENT, or HALF-DAY


class SchoolCreate(BaseModel):
    name: str
    short_name: Optional[str] = None
    slug: Optional[str] = ""
    branch: Optional[str] = ""
    domain_email: Optional[str] = ""
    logo_url: Optional[str] = ""
    primary_color: Optional[str] = ""
    welcome_message: Optional[str] = ""
    udise: Optional[str] = ""
    school_type: str = "GOVERNMENT"  # GOVERNMENT or LOW_FEE_PRIVATE
    education_level: Optional[str] = "K10_SCHOOL"  # K10_SCHOOL | PU_COLLEGE | DEGREE_COLLEGE | COMPOSITE
    address: Optional[str] = ""
    upi_id: Optional[str] = ""
    upi_payee_name: Optional[str] = ""
    is_default: Optional[bool] = False
    feature_access: Optional[dict] = None
    ui_preferences: Optional[dict] = None


class SchoolUpdate(BaseModel):
    name: Optional[str] = None
    short_name: Optional[str] = None
    slug: Optional[str] = None
    branch: Optional[str] = None
    domain_email: Optional[str] = None
    logo_url: Optional[str] = None
    primary_color: Optional[str] = None
    welcome_message: Optional[str] = None
    udise: Optional[str] = None
    school_type: Optional[str] = None
    education_level: Optional[str] = None
    address: Optional[str] = None
    upi_id: Optional[str] = None
    upi_payee_name: Optional[str] = None
    status: Optional[str] = None
    is_default: Optional[bool] = None
    feature_access: Optional[dict] = None
    ui_preferences: Optional[dict] = None


class ForgotPasswordRequest(BaseModel):
    role: str
    identifier: str
    school_slug: Optional[str] = ""


class ForgotPasswordReset(BaseModel):
    reset_token: str
    otp_code: str
    new_password: str


class AdminDetailsUpdate(BaseModel):
    username: Optional[str] = None
    mobile: Optional[str] = None
    email: Optional[str] = None
    display_name: Optional[str] = None
    security_pin: Optional[str] = None
    new_password: Optional[str] = None


class AdminAuthUserUpdate(BaseModel):
    username: Optional[str] = None
    email: Optional[str] = None
    mobile: Optional[str] = None
    parent_email: Optional[str] = None
    display_name: Optional[str] = None
    is_active: Optional[bool] = None
    new_password: Optional[str] = None


class SwitchSchoolRequest(BaseModel):
    school_id: int


class FeeItemCreate(BaseModel):
    school_id: Optional[int] = None
    grade: str = "ALL"  # 'ALL' for school-wide or specific class label e.g. '5-A'
    name: str
    amount: float = 0
    frequency: str = "MONTHLY"  # MONTHLY, QUARTERLY, TERM, ANNUAL, ONE_TIME
    mandatory: bool = True


class FeeItemUpdate(BaseModel):
    grade: Optional[str] = None
    name: Optional[str] = None
    amount: Optional[float] = None
    frequency: Optional[str] = None
    mandatory: Optional[bool] = None


class StudentFeeUpdate(BaseModel):
    fee: Optional[dict] = None


class SchoolUpiUpdate(BaseModel):
    upi_id: str = ""
    upi_payee_name: Optional[str] = ""


class RolePermissionsUpdate(BaseModel):
    teacher: Optional[dict] = None
    student: Optional[dict] = None


class PhotoUploadPayload(BaseModel):
    photo_data: str = ""


class ManagementMemberCreate(BaseModel):
    school_id: Optional[int] = None
    emp_code: Optional[str] = ""
    full_name: str
    designation: Optional[str] = "Principal"
    email: Optional[str] = ""
    phone: Optional[str] = ""
    alt_phone: Optional[str] = ""
    education: Optional[str] = ""
    experience_years: Optional[str] = ""
    joining_date: Optional[str] = ""
    dob: Optional[str] = ""
    address: Optional[str] = ""
    emergency_contact: Optional[str] = ""
    photo_data: Optional[str] = ""


class ManagementMemberUpdate(BaseModel):
    emp_code: Optional[str] = None
    full_name: Optional[str] = None
    designation: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    alt_phone: Optional[str] = None
    education: Optional[str] = None
    experience_years: Optional[str] = None
    joining_date: Optional[str] = None
    dob: Optional[str] = None
    address: Optional[str] = None
    emergency_contact: Optional[str] = None
    photo_data: Optional[str] = None


class TeacherCreate(BaseModel):
    school_id: Optional[int] = None
    emp_code: Optional[str] = ""
    full_name: str
    subject: Optional[str] = ""
    assigned_classes: Optional[str] = ""
    primary_class_section: Optional[str] = ""
    is_primary_teacher: bool = False
    is_subject_teacher: bool = True
    is_sub_coordinator: bool = False
    experience_years: Optional[str] = ""
    education: Optional[str] = ""
    email: Optional[str] = ""
    phone: Optional[str] = ""
    alt_phone: Optional[str] = ""
    dob: Optional[str] = ""
    joining_date: Optional[str] = ""
    address: Optional[str] = ""
    emergency_contact: Optional[str] = ""
    login_pin: Optional[str] = "1234"
    photo_data: Optional[str] = ""


class TeacherUpdate(BaseModel):
    emp_code: Optional[str] = None
    full_name: Optional[str] = None
    subject: Optional[str] = None
    assigned_classes: Optional[str] = None
    primary_class_section: Optional[str] = None
    is_primary_teacher: Optional[bool] = None
    is_subject_teacher: Optional[bool] = None
    is_sub_coordinator: Optional[bool] = None
    experience_years: Optional[str] = None
    education: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    alt_phone: Optional[str] = None
    dob: Optional[str] = None
    joining_date: Optional[str] = None
    address: Optional[str] = None
    emergency_contact: Optional[str] = None
    login_pin: Optional[str] = None
    status: Optional[str] = None
    photo_data: Optional[str] = None


class TeacherAttendanceUpsert(BaseModel):
    att_date: Optional[str] = ""
    status: str  # PRESENT, HALF-DAY, ABSENT, LEAVE
    note: Optional[str] = ""


class TeacherMarkAllRequest(BaseModel):
    school_id: Optional[int] = None
    att_date: Optional[str] = ""


class TeacherReviewCreate(BaseModel):
    school_id: Optional[int] = None
    grade: str = "5-A"
    test_id: Optional[int] = None
    test_name: Optional[str] = ""
    teacher_id: Optional[int] = None
    student_id: Optional[int] = None
    student_name: Optional[str] = ""
    is_anonymous: bool = False
    rating: int  # 1 to 5
    feedback: Optional[str] = ""


class WhatsAppGroupUpdate(BaseModel):
    group_name: Optional[str] = None
    invite_link: Optional[str] = None
    auto_remind_enabled: Optional[bool] = None
    webhook_url: Optional[str] = None


class CalendarEventCreate(BaseModel):
    school_id: Optional[int] = None
    grade: str = "ALL"  # 'ALL' or class label e.g. '5-A'
    event_type: str = "EVENT"  # EXAM, EVENT, HOLIDAY, PTM, ASSIGNMENT, SPORTS, OTHER
    title: str
    description: Optional[str] = ""
    event_date: str  # YYYY-MM-DD
    event_time: Optional[str] = ""
    end_time: Optional[str] = ""
    venue: Optional[str] = ""
    remind_days_before: int = 1
    send_reminder_now: bool = False


class CalendarEventUpdate(BaseModel):
    grade: Optional[str] = None
    event_type: Optional[str] = None
    title: Optional[str] = None
    description: Optional[str] = None
    event_date: Optional[str] = None
    event_time: Optional[str] = None
    end_time: Optional[str] = None
    venue: Optional[str] = None
    remind_days_before: Optional[int] = None


class SendReminderRequest(BaseModel):
    custom_message: Optional[str] = ""
    actor: Optional[str] = "School Management"




class ParakhUpdate(BaseModel):
    stage: Optional[str] = None
    self_reflection: Optional[str] = None
    peer_feedback: Optional[str] = None
    parent_input: Optional[str] = None
    domains: Optional[dict] = None


class MicroLogCreate(BaseModel):
    voice: str = "TEACHER"  # TEACHER, STUDENT, PEER, PARENT
    domain: str = "Cognitive"
    level: str = "Proficient"
    tag: str
    note: Optional[str] = ""
    logged_date: Optional[str] = ""


class AttendanceHistoryUpsert(BaseModel):
    att_date: str  # YYYY-MM-DD
    status: str  # PRESENT, ABSENT, HALF-DAY


class CertificateCreate(BaseModel):
    school_id: Optional[int] = None
    student_id: int
    cert_type: str = "BONAFIDE"  # TC, BONAFIDE, STUDY, FEE_CLEARANCE
    purpose: Optional[str] = ""
    conduct: Optional[str] = "Good"
    leaving_reason: Optional[str] = ""


class PtmGenerateRequest(BaseModel):
    school_id: Optional[int] = None
    grade: str = "5-A"
    ptm_date: str
    start_time: str = "10:00"
    duration_mins: int = 10
    room: Optional[str] = ""


class PtmSlotUpdate(BaseModel):
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    room: Optional[str] = None
    status: Optional[str] = None


class DpdpConsentUpdate(BaseModel):
    academic: bool = True
    whatsapp: bool = True
    photos: bool = False
    guardian_name: Optional[str] = ""
    consented_on: Optional[str] = ""


class DpdpEraseRequest(BaseModel):
    reason: Optional[str] = "Student withdrawn / graduated — DPDP Right to Erasure"
    actor: Optional[str] = "School Management"


class ClassCreate(BaseModel):
    school_id: Optional[int] = None
    grade_num: int  # 1-10 (School), 11-12 (PU), 13-20 (Degree Sem 1-8)
    section: str = "A"
    program_level: Optional[str] = "SCHOOL"
    stream: Optional[str] = ""
    combination: Optional[str] = ""
    semester_no: Optional[int] = 0
    custom_label: Optional[str] = ""


class TestCreate(BaseModel):
    school_id: Optional[int] = None
    grade: str = "5-A"
    name: str
    test_date: Optional[str] = ""


class TestUpdate(BaseModel):
    name: Optional[str] = None
    test_date: Optional[str] = None


class SubjectCreate(BaseModel):
    school_id: Optional[int] = None
    grade: str = "5-A"
    name: str
    default_total_marks: float = 100
    subject_code: Optional[str] = ""
    subject_type: Optional[str] = "CORE"
    credits: Optional[float] = 0
    internal_max: Optional[float] = 0
    external_max: Optional[float] = None
    stream: Optional[str] = ""


class SubjectUpdate(BaseModel):
    name: Optional[str] = None
    default_total_marks: Optional[float] = None
    subject_code: Optional[str] = None
    subject_type: Optional[str] = None
    credits: Optional[float] = None
    internal_max: Optional[float] = None
    external_max: Optional[float] = None
    stream: Optional[str] = None


class SubjectMarkInput(BaseModel):
    subject_id: int
    obtained_marks: Optional[float] = None
    total_marks: float = 100
    internal_marks: Optional[float] = None
    external_marks: Optional[float] = None


class CollegeCohortCreate(BaseModel):
    school_id: Optional[int] = None
    program_level: str = "PU"  # PU | DEGREE
    year_or_sem: int = 1       # PU: 1 or 2; Degree: 1..8
    stream: str = "Science"    # Science/Commerce/Arts or B.Sc/B.Com/BBA/BCA/B.A./B.E. / B.Tech
    combination: str = "PCMB"
    section: str = "A"
    second_language: Optional[str] = "Kannada"
    seed_subjects: bool = True


class CollegeSeedSubjectsPayload(BaseModel):
    school_id: Optional[int] = None
    grade: str
    program_level: str = "PU"
    stream: str = "Science"
    combination: str = "PCMB"
    semester_no: int = 0
    second_language: Optional[str] = "Kannada"
    replace_existing: bool = False


class CollegeStudentRecordUpsert(BaseModel):
    grade: Optional[str] = None
    program_level: Optional[str] = "PU"
    stream: Optional[str] = ""
    combination: Optional[str] = ""
    semester_no: Optional[int] = 0
    second_language: Optional[str] = ""
    open_elective: Optional[str] = ""
    skill_course: Optional[str] = ""
    mentor_name: Optional[str] = ""
    project_title: Optional[str] = ""
    internship_org: Optional[str] = ""
    exam_prep_track: Optional[str] = ""
    placement_status: Optional[str] = "NOT_APPLICABLE"
    hall_ticket_status: Optional[str] = "AUTO"
    remarks: Optional[str] = "" 


class StudentReportUpsert(BaseModel):
    test_id: int
    marks: List[SubjectMarkInput] = []
    remark: Optional[str] = None


class GridMarkCell(BaseModel):
    student_id: int
    subject_id: int
    obtained_marks: Optional[float] = None
    total_marks: float = 100
    internal_marks: Optional[float] = None
    external_marks: Optional[float] = None


class MarksGridBatchUpsert(BaseModel):
    school_id: Optional[int] = None
    grade: str = "5-A"
    test_id: int
    cells: List[GridMarkCell] = []


class DiaryCreate(BaseModel):
    school_id: Optional[int] = None
    grade: str = "5-A"
    entry_type: str = "ASSIGNMENT"  # ASSIGNMENT or DIARY
    subject: str = "General"
    title: str
    details: Optional[str] = ""
    due_date: Optional[str] = ""


class DiaryUpdate(BaseModel):
    entry_type: Optional[str] = None
    subject: Optional[str] = None
    title: Optional[str] = None
    details: Optional[str] = None
    due_date: Optional[str] = None
    done: Optional[bool] = None


class NoticeCreate(BaseModel):
    school_id: Optional[int] = None
    grade: str = "5-A"
    category: str = "ANNOUNCEMENT"  # ANNOUNCEMENT, NOTICE, or NEWSLETTER
    title: str
    body: str
    notice_date: Optional[str] = ""
    pinned: bool = False
    publish_at: Optional[str] = ""   # Optional YYYY-MM-DD or YYYY-MM-DDTHH:MM
    expires_at: Optional[str] = ""   # Optional YYYY-MM-DD or YYYY-MM-DDTHH:MM


class NoticeUpdate(BaseModel):
    category: Optional[str] = None
    title: Optional[str] = None
    body: Optional[str] = None
    notice_date: Optional[str] = None
    pinned: Optional[bool] = None
    publish_at: Optional[str] = None
    expires_at: Optional[str] = None


class LeaveRequestCreate(BaseModel):
    school_id: Optional[int] = None
    applicant_role: Optional[str] = None  # student | teacher | management
    applicant_id: Optional[int] = None
    applicant_name: Optional[str] = ""
    applicant_designation: Optional[str] = ""
    grade: Optional[str] = ""
    leave_type: str = "CASUAL"  # CASUAL, SICK, MEDICAL, HALF_DAY, EXAM, EARNED, MATERNITY, EMERGENCY, OTHER
    start_date: str  # YYYY-MM-DD
    end_date: str    # YYYY-MM-DD
    reason: str
    substitute_teacher_id: Optional[int] = None
    substitute_teacher_name: Optional[str] = ""
    handover_to: Optional[str] = ""
    attachment_note: Optional[str] = ""


class LeaveActionPayload(BaseModel):
    action: str  # APPROVE | RECOMMEND | REJECT | CANCEL
    remarks: Optional[str] = ""
    substitute_teacher_id: Optional[int] = None
    substitute_teacher_name: Optional[str] = None


class TeacherScheduleSlotUpsert(BaseModel):
    school_id: Optional[int] = None
    teacher_id: int
    day_of_week: str  # MONDAY..SATURDAY
    period_no: int = 1
    start_time: Optional[str] = ""
    end_time: Optional[str] = ""
    grade: Optional[str] = ""
    subject: Optional[str] = ""
    room: Optional[str] = ""
    slot_type: str = "CLASS"  # CLASS | LAB | FREE | DUTY | ACTIVITY | SUBSTITUTION
    notes: Optional[str] = ""


class TeacherScheduleSlotUpdate(BaseModel):
    day_of_week: Optional[str] = None
    period_no: Optional[int] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    grade: Optional[str] = None
    subject: Optional[str] = None
    room: Optional[str] = None
    slot_type: Optional[str] = None
    notes: Optional[str] = None


class SeedScheduleRequest(BaseModel):
    school_id: Optional[int] = None
    teacher_id: int
    overwrite: bool = False


class BulkCsvImportPayload(BaseModel):
    school_id: Optional[int] = None
    default_grade: Optional[str] = "5-A"
    csv_text: Optional[str] = ""
    file_name: Optional[str] = ""
    file_base64: Optional[str] = ""
    update_existing: bool = False


MAX_DOC_IMPORT_BYTES = 8 * 1024 * 1024  # 8 MB for Word / PDF / Excel / CSV

STUDENT_KNOWN_HEADERS = {
    "full_name", "student_name", "name", "candidate_name", "pupil_name", "learner_name",
    "student", "name_of_student", "name_of_the_student", "student_full_name",
    "roll_no", "roll", "roll_number", "rollno", "reg_no", "register_no", "register_number",
    "registration_no", "usn", "admission_no", "sl_no", "sr_no", "s_no", "serial_no",
    "grade", "class", "class_section", "section_label", "batch", "pu_class", "puc_class",
    "program", "semester", "course_batch", "class_batch", "section",
    "dob", "date_of_birth", "dob_ddmmyyyy", "birth_date", "admission_date", "joining_date",
    "father_name", "father", "father_phone", "father_mobile", "father_occupation",
    "mother_name", "mother", "mother_phone", "mother_mobile", "mother_occupation",
    "guardian_name", "guardian", "guardian_relation", "guardian_phone", "guardian_mobile",
    "student_phone", "student_mobile", "student_mobile_no", "student_mobile_number", "student_contact",
    "mobile_no", "mobile_number",
    "parent_name", "parent_phone", "phone", "mobile", "contact", "contact_no", "phone_number",
    "email", "email_address", "student_email", "student_email_address", "login_email", "parent_email", "guardian_email",
    "address", "address_line1", "address_1", "address_line2", "address_2",
    "city", "town", "state", "pincode", "pin", "pin_code", "postal_code",
    "commute_mode", "transport", "transport_mode", "commute_details", "bus_route",
    "second_language", "lang2", "open_elective", "elective", "skill_course",
    "mentor_name", "mentor", "exam_prep_track", "prep_track", "project_title",
    "internship_org", "placement_status", "stream", "combination",
}

_NOISE_NAME_RE = re.compile(
    r"^(?:page\s*\d+|student\s*(?:list|roster|details|directory|import|master)|"
    r"class\s+\d|std\.?\s*\d|1st\s+puc|2nd\s+puc|semester\s+\d|academic\s+year|"
    r"principal\s*signature|signature|date\s*:|total\s*(?:students)?\s*:|"
    r"sl\.?\s*no\.?$|sr\.?\s*no\.?$|s\.?\s*no\.?$|roll\s*no\.?$|full\s*name$|student\s*name$|name$)",
    re.IGNORECASE,
)


def _cell_to_str(val) -> str:
    if val is None:
        return ""
    if isinstance(val, datetime):
        return val.strftime("%Y-%m-%d")
    if hasattr(val, "strftime") and not isinstance(val, str):
        try:
            return val.strftime("%Y-%m-%d")
        except Exception:
            pass
    if isinstance(val, float) and val.is_integer():
        return str(int(val))
    return " ".join(str(val).replace("\xa0", " ").split())


def _is_header_row(cells: list[str]) -> bool:
    norm = [_normalize_csv_header(c) for c in cells if str(c or "").strip()]
    if not norm:
        return False
    hits = sum(1 for h in norm if h in STUDENT_KNOWN_HEADERS)
    if hits >= 2:
        return True
    if len(norm) == 1 and norm[0] in ("full_name", "student_name", "name", "candidate_name", "name_of_student", "name_of_the_student", "student_full_name"):
        return True
    return False


def _clean_list_line_to_student(line: str) -> Optional[dict]:
    """Convert a plain or numbered text line (from Word/PDF/CSV/TXT) into a student dict."""
    s = " ".join(str(line or "").replace("\xa0", " ").split()).strip()
    if not s or len(s) < 2:
        return None
    if _NOISE_NAME_RE.match(s):
        return None
    s = re.sub(r"^[•●▪◦\-*>]+\s*", "", s).strip()
    if not s:
        return None

    if re.search(r"\b(?:name|student)\s*[:=]", s, re.IGNORECASE):
        rec = {}
        parts = re.split(r"[|;,]+", s)
        for p in parts:
            if ":" in p or "=" in p:
                k, v = re.split(r"[:=]", p, maxsplit=1)
                nk = _normalize_csv_header(k)
                if nk in STUDENT_KNOWN_HEADERS and v.strip():
                    rec[nk] = v.strip()
        if rec.get("full_name") or rec.get("student_name") or rec.get("name"):
            return rec

    for sep in ("\t", "|", ","):
        if sep in s:
            cols = [c.strip() for c in s.split(sep)]
            non_empty = [c for c in cols if c]
            if len(non_empty) >= 2:
                first, second = non_empty[0], non_empty[1]
                if re.fullmatch(r"[A-Za-z0-9\-/]{1,12}\.?", first) and re.search(r"[A-Za-z]{2,}", second) and not _NOISE_NAME_RE.match(second):
                    rec = {"full_name": second}
                    clean_r = first.rstrip(".")
                    if not re.fullmatch(r"\d{1,3}", clean_r) or len(clean_r) >= 2:
                        rec["roll_no"] = clean_r[:10]
                    for extra in non_empty[2:]:
                        dig = re.sub(r"\D+", "", extra)
                        if "@" in extra:
                            rec.setdefault("email", extra)
                        elif len(dig) == 10:
                            rec.setdefault("parent_phone", dig)
                        elif re.fullmatch(r"\d{1,2}-[A-Za-z0-9 ]+", extra) or re.match(r"^(?:1st|2nd)\s+PUC|^(?:B\.?Sc|B\.?Com|BCA|BBA|B\.?A\.?)", extra, re.I):
                            rec.setdefault("grade", extra)
                    return rec
                if re.search(r"[A-Za-z]{2,}", first) and not _NOISE_NAME_RE.match(first):
                    rec = {"full_name": first}
                    for extra in non_empty[1:]:
                        dig = re.sub(r"\D+", "", extra)
                        if "@" in extra:
                            rec.setdefault("email", extra)
                        elif len(dig) == 10:
                            rec.setdefault("parent_phone", dig)
                        elif re.fullmatch(r"\d{1,2}-[A-Za-z0-9 ]+", extra) or re.match(r"^(?:1st|2nd)\s+PUC|^(?:B\.?Sc|B\.?Com|BCA|BBA|B\.?A\.?)", extra, re.I):
                            rec.setdefault("grade", extra)
                    return rec

    roll_hint = ""
    m_num = re.match(r"^([A-Za-z0-9\-]{1,12})[.)\-:]\s+(.+)$", s)
    if m_num:
        prefix, rest = m_num.group(1).strip(), m_num.group(2).strip()
        if re.search(r"[A-Za-z]{2,}", rest):
            s = rest
            if re.search(r"[A-Za-z]", prefix):
                roll_hint = prefix[:10]
    else:
        m_sp = re.match(r"^(\d{1,3})\s+([A-Za-z][A-Za-z .'-]{1,})$", s)
        if m_sp:
            s = m_sp.group(2).strip()

    phone_hint = ""
    m_ph = re.search(r"\b(\d{10})\b", s)
    if m_ph:
        phone_hint = m_ph.group(1)
        s = re.sub(r"\b\d{10}\b", "", s).strip(" -|,;:")

    if len(s) < 2 or not re.search(r"[A-Za-z]{2,}", s) or _NOISE_NAME_RE.match(s):
        return None
    if len(s) > 120:
        return None
    rec = {"full_name": s}
    if roll_hint:
        rec["roll_no"] = roll_hint
    if phone_hint:
        rec["parent_phone"] = phone_hint
    return rec


def _matrix_to_student_rows(matrix: list[list[str]]) -> tuple[list[str], list[tuple[int, dict]]]:
    """Convert any 2D cell matrix (from Excel, Word table, PDF table, or CSV) into normalized student rows."""
    cleaned_matrix: list[tuple[int, list[str]]] = []
    for idx, raw_r in enumerate(matrix, start=1):
        cells = [_cell_to_str(c) for c in (raw_r or [])]
        if any(cells):
            cleaned_matrix.append((idx, cells))
    if not cleaned_matrix:
        return [], []

    header_pos = None
    for pos in range(min(6, len(cleaned_matrix))):
        if _is_header_row(cleaned_matrix[pos][1]):
            header_pos = pos
            break

    if header_pos is not None:
        raw_headers = cleaned_matrix[header_pos][1]
        norm_headers = [_normalize_csv_header(h) for h in raw_headers]
        rows_out: list[tuple[int, dict]] = []
        for orig_idx, cells in cleaned_matrix[header_pos + 1:]:
            if _is_header_row(cells):
                continue
            d: dict[str, str] = {}
            for ci, nk in enumerate(norm_headers):
                if not nk or ci >= len(cells):
                    continue
                val = cells[ci].strip()
                if val and (nk not in d or not d[nk]):
                    d[nk] = val
            if d:
                rows_out.append((orig_idx, d))
                if len(rows_out) >= MAX_CSV_IMPORT_ROWS:
                    break
        return [h for h in norm_headers if h], rows_out

    rows_out = []
    for orig_idx, cells in cleaned_matrix:
        non_empty = [c for c in cells if c]
        if not non_empty:
            continue
        if len(non_empty) == 1:
            rec = _clean_list_line_to_student(non_empty[0])
        else:
            rec = _clean_list_line_to_student("\t".join(non_empty))
        if rec:
            rows_out.append((orig_idx, rec))
            if len(rows_out) >= MAX_CSV_IMPORT_ROWS:
                break
    headers_seen = []
    for _, rd in rows_out[:20]:
        for k in rd.keys():
            if k not in headers_seen:
                headers_seen.append(k)
    return headers_seen or ["full_name"], rows_out


def _parse_xlsx_bytes(raw_bytes: bytes) -> list[list[str]]:
    """Parse .xlsx using openpyxl if installed, else pure-Python stdlib ZIP+XML fallback."""
    try:
        import openpyxl  # type: ignore
        wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=True)
        try:
            for ws in wb.worksheets:
                mat = [[_cell_to_str(c) for c in row] for row in ws.iter_rows(values_only=True)]
                if any(any(r) for r in mat):
                    return mat
            return []
        finally:
            wb.close()
    except ImportError:
        pass
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read Excel (.xlsx) workbook: {str(exc)[:160]}")

    try:
        with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as zf:
            shared_strings: list[str] = []
            if "xl/sharedStrings.xml" in zf.namelist():
                ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
                for si in ss_root.iter():
                    if si.tag.endswith("}si") or si.tag == "si":
                        txt = "".join(t.text or "" for t in si.iter() if t.tag.endswith("}t") or t.tag == "t")
                        shared_strings.append(txt)
            sheet_names = sorted(n for n in zf.namelist() if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", n))
            if not sheet_names:
                return []
            ws_root = ET.fromstring(zf.read(sheet_names[0]))
            mat: list[list[str]] = []

            def _col_to_idx(ref: str) -> int:
                letters = re.match(r"^([A-Za-z]+)", ref or "")
                if not letters:
                    return -1
                idx = 0
                for ch in letters.group(1).upper():
                    idx = idx * 26 + (ord(ch) - ord("A") + 1)
                return idx - 1

            for row_el in ws_root.iter():
                if not (row_el.tag.endswith("}row") or row_el.tag == "row"):
                    continue
                row_vals: list[str] = []
                for c_el in row_el:
                    if not (c_el.tag.endswith("}c") or c_el.tag == "c"):
                        continue
                    c_idx = _col_to_idx(c_el.attrib.get("r", ""))
                    c_type = c_el.attrib.get("t", "")
                    val_txt = ""
                    if c_type == "inlineStr":
                        val_txt = "".join(t.text or "" for t in c_el.iter() if t.tag.endswith("}t") or t.tag == "t")
                    else:
                        v_el = next((ch for ch in c_el if ch.tag.endswith("}v") or ch.tag == "v"), None)
                        if v_el is not None and v_el.text is not None:
                            if c_type == "s":
                                try:
                                    val_txt = shared_strings[int(v_el.text)]
                                except Exception:
                                    val_txt = v_el.text
                            else:
                                val_txt = v_el.text
                    if c_idx >= 0:
                        while len(row_vals) <= c_idx:
                            row_vals.append("")
                        row_vals[c_idx] = _cell_to_str(val_txt)
                    else:
                        row_vals.append(_cell_to_str(val_txt))
                if any(row_vals):
                    mat.append(row_vals)
            return mat
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="Invalid Excel file. Please upload a valid .xlsx file (or save legacy .xls as .xlsx / .csv).")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to parse Excel workbook: {str(exc)[:160]}")


def _parse_docx_bytes(raw_bytes: bytes) -> tuple[list[list[str]], list[str]]:
    """Parse Word (.docx) tables and paragraphs using python-docx if installed, else stdlib ZIP+XML fallback."""
    table_rows: list[list[str]] = []
    para_lines: list[str] = []
    try:
        import docx  # type: ignore
        doc = docx.Document(io.BytesIO(raw_bytes))
        for tbl in doc.tables:
            for row in tbl.rows:
                cells = [_cell_to_str(cell.text) for cell in row.cells]
                if any(cells):
                    table_rows.append(cells)
        for p in doc.paragraphs:
            t = _cell_to_str(p.text)
            if t:
                para_lines.append(t)
        return table_rows, para_lines
    except ImportError:
        pass
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read Word (.docx) document: {str(exc)[:160]}")

    try:
        with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as zf:
            if "word/document.xml" not in zf.namelist():
                raise HTTPException(status_code=400, detail="Invalid Word (.docx) file: missing document content.")
            root = ET.fromstring(zf.read("word/document.xml"))
            ns_w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

            def _extract_p_text(p_el) -> str:
                return _cell_to_str("".join(t.text or "" for t in p_el.iter(f"{ns_w}t")))

            body = root.find(f"{ns_w}body")
            if body is not None:
                for child in body:
                    if child.tag == f"{ns_w}tbl":
                        for tr in child.findall(f"{ns_w}tr"):
                            cells = []
                            for tc in tr.findall(f"{ns_w}tc"):
                                txt = " ".join(filter(None, (_extract_p_text(p) for p in tc.findall(f"{ns_w}p"))))
                                cells.append(_cell_to_str(txt))
                            if any(cells):
                                table_rows.append(cells)
                    elif child.tag == f"{ns_w}p":
                        txt = _extract_p_text(child)
                        if txt:
                            para_lines.append(txt)
            return table_rows, para_lines
    except HTTPException:
        raise
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="Invalid Word file. Please upload a .docx file (legacy .doc files should be saved as .docx).")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to parse Word document: {str(exc)[:160]}")


def _parse_pdf_bytes(raw_bytes: bytes) -> tuple[list[list[str]], list[str]]:
    """Extract tables and text lines from a PDF using pdfplumber -> pypdf fallback."""
    table_rows: list[list[str]] = []
    text_lines: list[str] = []

    try:
        import pdfplumber  # type: ignore
        with pdfplumber.open(io.BytesIO(raw_bytes)) as pdf:
            for page in pdf.pages:
                for tbl in (page.extract_tables() or []):
                    for row in (tbl or []):
                        cells = [_cell_to_str(c) for c in (row or [])]
                        if any(cells):
                            table_rows.append(cells)
                txt = page.extract_text() or ""
                for ln in txt.splitlines():
                    cl = _cell_to_str(ln)
                    if cl:
                        text_lines.append(cl)
        return table_rows, text_lines
    except ImportError:
        pass
    except Exception:
        pass

    try:
        from pypdf import PdfReader  # type: ignore
        reader = PdfReader(io.BytesIO(raw_bytes))
        for page in reader.pages:
            txt = page.extract_text() or ""
            for ln in txt.splitlines():
                cl = _cell_to_str(ln)
                if cl:
                    text_lines.append(cl)
        return table_rows, text_lines
    except ImportError:
        raise HTTPException(
            status_code=500,
            detail="PDF parser library (pypdf / pdfplumber) is not installed on this server. Run: pip install -r backend/requirements.txt",
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read PDF file: {str(exc)[:160]}")


def _extract_student_rows_from_input(
    csv_text: Optional[str] = "",
    file_name: Optional[str] = "",
    file_base64: Optional[str] = "",
) -> tuple[str, list[str], list[tuple[int, dict]]]:
    """
    Unified student extractor supporting:
      - Word documents (.docx) — tables & numbered/plain name lists
      - PDF files (.pdf)       — tables & text lists
      - Excel files (.xlsx)    — structured sheets & single-column name lists
      - CSV / TXT files or pasted text — structured CSV or plain line-by-line name lists
    """
    fname = (file_name or "").strip()
    ext = os.path.splitext(fname.lower())[1] if fname else ""

    if file_base64 and str(file_base64).strip():
        b64_str = str(file_base64).strip()
        if "," in b64_str and b64_str.lower().startswith("data:"):
            b64_str = b64_str.split(",", 1)[1]
        try:
            raw_bytes = base64.b64decode(b64_str, validate=False)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid base64 file payload.")
        if not raw_bytes:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        if len(raw_bytes) > MAX_DOC_IMPORT_BYTES:
            raise HTTPException(status_code=413, detail="Uploaded file is too large (max 8 MB).")

        if ext == ".doc":
            raise HTTPException(status_code=400, detail="Legacy .doc format is not supported directly. Please save as .docx in Word and upload again.")
        if ext == ".xls":
            if raw_bytes[:2] == b"PK":
                ext = ".xlsx"
            else:
                try:
                    import xlrd  # type: ignore
                    wb = xlrd.open_workbook(file_contents=raw_bytes)
                    sh = wb.sheet_by_index(0)
                    mat = [[_cell_to_str(sh.cell_value(r, c)) for c in range(sh.ncols)] for r in range(sh.nrows)]
                    hdrs, rows = _matrix_to_student_rows(mat)
                    if not rows:
                        raise HTTPException(status_code=400, detail="No student records found in Excel (.xls) file.")
                    return "EXCEL (.xls)", hdrs, rows
                except ImportError:
                    raise HTTPException(status_code=400, detail="Please save legacy .xls files as .xlsx (Excel Workbook) or .csv and upload again.")

        if ext == ".xlsx":
            mat = _parse_xlsx_bytes(raw_bytes)
            hdrs, rows = _matrix_to_student_rows(mat)
            if not rows:
                raise HTTPException(status_code=400, detail="No student names or rows found in the Excel (.xlsx) workbook.")
            return "EXCEL (.xlsx)", hdrs, rows

        if ext == ".docx":
            tbl_rows, para_lines = _parse_docx_bytes(raw_bytes)
            hdrs, rows = _matrix_to_student_rows(tbl_rows) if tbl_rows else ([], [])
            if not rows and para_lines:
                line_mat = [[ln] for ln in para_lines]
                hdrs, rows = _matrix_to_student_rows(line_mat)
            if not rows:
                raise HTTPException(status_code=400, detail="No student names found in the Word (.docx) document.")
            return "WORD (.docx)", hdrs, rows

        if ext == ".pdf":
            tbl_rows, text_lines = _parse_pdf_bytes(raw_bytes)
            hdrs, rows = _matrix_to_student_rows(tbl_rows) if tbl_rows else ([], [])
            if not rows and text_lines:
                split_mat = []
                for ln in text_lines:
                    if "\t" in ln:
                        split_mat.append(ln.split("\t"))
                    elif "|" in ln:
                        split_mat.append(ln.split("|"))
                    elif "," in ln:
                        split_mat.append(next(csv.reader([ln])))
                    else:
                        split_mat.append([ln])
                hdrs, rows = _matrix_to_student_rows(split_mat)
            if not rows:
                raise HTTPException(status_code=400, detail="No readable student names found in the PDF. Ensure the PDF contains selectable text or tables (not a blank scanned image).")
            return "PDF (.pdf)", hdrs, rows

        try:
            csv_text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            csv_text = raw_bytes.decode("latin-1", errors="ignore")

    raw_txt = str(csv_text or "").lstrip("\ufeff")
    if not raw_txt.strip():
        raise HTTPException(status_code=400, detail="Upload a Word (.docx), PDF (.pdf), Excel (.xlsx), or CSV file, or paste student names / CSV rows.")
    if len(raw_txt.encode("utf-8")) > MAX_CSV_IMPORT_BYTES:
        raise HTTPException(status_code=413, detail="Pasted text is too large (max 2 MB).")

    parsed_mat = [row for row in csv.reader(io.StringIO(raw_txt)) if any(str(c or "").strip() for c in row)]
    hdrs, rows = _matrix_to_student_rows(parsed_mat)
    if not rows:
        raise HTTPException(status_code=400, detail="No valid student rows found. Make sure each row includes at least the student's Full Name.")
    fmt_label = f"CSV ({fname})" if fname else "CSV / Text"
    return fmt_label, hdrs, rows


def _next_auto_roll_no(existing_rolls: set[str], grade_counters: dict[str, int], grade: str) -> str:
    """Allocate the next collision-free zero-padded sequential roll number for a class/batch."""
    if grade not in grade_counters:
        max_n = 0
        for r in existing_rolls:
            m = re.fullmatch(r"0*(\d+)", str(r or "").strip())
            if m:
                max_n = max(max_n, int(m.group(1)))
        grade_counters[grade] = max_n + 1
    while True:
        cand_num = grade_counters[grade]
        grade_counters[grade] = cand_num + 1
        cand = f"{cand_num:02d}"
        if cand.lower() not in existing_rolls:
            existing_rolls.add(cand.lower())
            return cand


MAX_CSV_IMPORT_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_CSV_IMPORT_ROWS = 2000


def _normalize_csv_header(h: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(h or "").replace("\ufeff", "").strip().lower()).strip("_")


def _parse_bulk_csv(csv_text: str) -> tuple[list[str], list[tuple[int, dict]]]:
    raw = str(csv_text or "").lstrip("\ufeff")
    if not raw.strip():
        raise HTTPException(status_code=400, detail="CSV content is empty. Upload a .csv file or paste CSV rows.")
    if len(raw.encode("utf-8")) > MAX_CSV_IMPORT_BYTES:
        raise HTTPException(status_code=413, detail="CSV file is too large (max 2 MB per import).")
    reader = csv.DictReader(io.StringIO(raw))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV header row is missing.")
    headers = [_normalize_csv_header(h) for h in reader.fieldnames if h is not None]
    rows: list[tuple[int, dict]] = []
    for row_idx, raw_row in enumerate(reader, start=2):
        norm_row: dict[str, str] = {}
        has_any = False
        for k, v in (raw_row or {}).items():
            if k is None:
                continue
            nk = _normalize_csv_header(k)
            val = (v if isinstance(v, str) else "").strip()
            if val:
                has_any = True
            if nk and (nk not in norm_row or not norm_row[nk]):
                norm_row[nk] = val
        if not has_any:
            continue
        rows.append((row_idx, norm_row))
        if len(rows) > MAX_CSV_IMPORT_ROWS:
            raise HTTPException(status_code=400, detail=f"Maximum {MAX_CSV_IMPORT_ROWS} rows allowed per bulk CSV import.")
    if not rows:
        raise HTTPException(status_code=400, detail="CSV contains headers but no data rows.")
    return headers, rows


def _pick_csv_val(row: dict, aliases: tuple[str, ...]) -> str:
    for a in aliases:
        v = (row.get(a) or "").strip()
        if v:
            return v
    return ""


def _parse_csv_bool(raw: str, default: bool = False) -> bool:
    v = (raw or "").strip().lower()
    if not v:
        return default
    if v in ("1", "true", "yes", "y", "on"):
        return True
    if v in ("0", "false", "no", "n", "off"):
        return False
    return default


def _parse_csv_dob(raw: str) -> str:
    text = (raw or "").strip()
    if not text:
        return ""
    m_iso = re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", text)
    if m_iso:
        y, mo, d = m_iso.groups()
        text = f"{int(d):02d}{int(mo):02d}{y}"
    else:
        m_dmy = re.fullmatch(r"(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})", text)
        if m_dmy:
            d, mo, y = m_dmy.groups()
            text = f"{int(d):02d}{int(mo):02d}{y}"
    return validate_dob_ddmmyyyy(text)


def _ensure_class_for_grade_label(cur, school_id: int, grade_label: str):
    m = re.fullmatch(r"(\d{1,2})-(.+)", (grade_label or "").strip())
    if not m:
        return
    gnum = int(m.group(1))
    sec = " ".join(m.group(2).split())[:30]
    if 1 <= gnum <= 10 and sec:
        label = f"{gnum}-{sec}"[:40]
        cur.execute(
            """
            INSERT INTO classes (school_id, grade_num, section, label)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT DO NOTHING;
            """,
            (school_id, gnum, sec, label),
        )
        seed_default_tests_and_subjects(cur, school_id, label)


class BulkMarksCsvImportPayload(BaseModel):
    school_id: Optional[int] = None
    grade: str = "5-A"
    test_id: int
    csv_text: str
    clear_blank_marks: bool = False


def _strip_subject_header_max(norm_header: str) -> tuple[str, Optional[float]]:
    """
    Extract base normalized subject name and optional max marks suffix from headers like:
      'english_100' -> ('english', 100.0)
      'mathematics_max_50' -> ('mathematics', 50.0)
      'science' -> ('science', None)
    """
    m = re.match(r"^(.+?)(?:_max)?_(\d+(?:_\d+)?)$", norm_header)
    if m:
        base = m.group(1).strip("_")
        num_str = m.group(2).replace("_", ".")
        try:
            val = float(num_str)
            if 0 < val <= 10000 and base:
                return base, val
        except ValueError:
            pass
    return norm_header, None


def _parse_mark_cell(raw_val: str, default_total: float) -> Optional[tuple[float, float]]:
    """Parse a CSV mark cell ('85', '42.5', '42/50', or blank/'N/A'/'AB' -> None)."""
    s = (raw_val or "").strip()
    if not s or s.upper() in ("N/A", "NA", "-", "--", "AB", "ABSENT"):
        return None
    if "/" in s:
        parts = s.split("/", 1)
        try:
            obt = float(parts[0].strip())
            tot = float(parts[1].strip())
        except ValueError:
            raise ValueError(f"Invalid mark format '{s}' (use number or obtained/total like 42/50)")
    else:
        try:
            obt = float(s)
            tot = float(default_total)
        except ValueError:
            raise ValueError(f"Invalid numeric mark '{s}'")
    if tot <= 0 or tot > 10000:
        raise ValueError(f"Total marks ({tot}) must be between 1 and 10000")
    if obt < 0 or obt > tot:
        raise ValueError(f"Obtained marks ({obt}) must be between 0 and total marks ({tot})")
    return round(obt, 2), round(tot, 2)


class BulkAttendanceCsvImportPayload(BaseModel):
    school_id: Optional[int] = None
    grade: str = "5-A"
    csv_text: str
    overwrite_existing: bool = True


def _parse_csv_iso_date(raw: str) -> Optional[str]:
    """Parse common date formats (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, YYYY_MM_DD, DDMMYYYY) into YYYY-MM-DD."""
    s = str(raw or "").strip()
    if not s:
        return None
    # Strip optional weekday prefixes/suffixes like "2026-12-01 (Tue)" or "01-12-2026_mon"
    s_clean = re.sub(r"\s*\([^)]*\)\s*", "", s).strip()
    # Normalized header forms (e.g. "2026_12_01" or "01_12_2026")
    m_ymd = re.fullmatch(r"(\d{4})[-/._](\d{1,2})[-/._](\d{1,2})", s_clean)
    if m_ymd:
        y, mo, d = map(int, m_ymd.groups())
        if 2000 <= y <= 2100:
            try:
                return datetime(y, mo, d).strftime("%Y-%m-%d")
            except ValueError:
                return None
    m_dmy = re.fullmatch(r"(\d{1,2})[-/._](\d{1,2})[-/._](\d{4})", s_clean)
    if m_dmy:
        d, mo, y = map(int, m_dmy.groups())
        if 2000 <= y <= 2100:
            try:
                return datetime(y, mo, d).strftime("%Y-%m-%d")
            except ValueError:
                return None
    m_8 = re.fullmatch(r"(\d{8})", s_clean)
    if m_8:
        digits = m_8.group(1)
        # Try YYYYMMDD first if leading year is 20xx
        if digits.startswith("20"):
            try:
                return datetime.strptime(digits, "%Y%m%d").strftime("%Y-%m-%d")
            except ValueError:
                pass
        try:
            return datetime.strptime(digits, "%d%m%Y").strftime("%Y-%m-%d")
        except ValueError:
            return None
    return None


def _parse_attendance_cell(raw_val: str) -> Optional[str]:
    """Normalize a CSV attendance value to PRESENT, HALF-DAY, ABSENT, or None (skip)."""
    s = " ".join(str(raw_val or "").strip().upper().split())
    if not s or s in ("-", "--", "N/A", "NA", "HOLIDAY", "HOL", "SUN", "SUNDAY", "OFF", "NONE"):
        return None
    if s in ("P", "PR", "PRESENT", "1", "YES", "Y"):
        return "PRESENT"
    if s in ("A", "AB", "ABSENT", "0", "NO", "N"):
        return "ABSENT"
    if s in ("H", "HD", "HALF", "HALF-DAY", "HALF_DAY", "HALF DAY", "0.5", "L", "LATE"):
        return "HALF-DAY"
    raise ValueError(f"Invalid status '{raw_val}' (use P/PRESENT, H/HALF-DAY, A/ABSENT, or blank)")


class BulkScheduleCsvImportPayload(BaseModel):
    school_id: Optional[int] = None
    default_teacher_id: Optional[int] = None
    csv_text: str
    overwrite_existing: bool = True
    clear_before_import: bool = False


def _parse_csv_period_no(raw: str) -> int:
    s = re.sub(r"^[^0-9]*", "", str(raw or "").strip())
    m = re.match(r"^(\d+)", s)
    if not m:
        raise ValueError(f"Invalid period_no '{raw}' (use 1 to 10)")
    p = int(m.group(1))
    if not (1 <= p <= 10):
        raise ValueError(f"period_no '{p}' out of range (must be 1 to 10)")
    return p


class AuthLoginRequest(BaseModel):
    role: str  # admin | management | teacher | student
    school_id: Optional[int] = None
    school_slug: Optional[str] = ""
    udise: Optional[str] = ""
    identifier: Optional[str] = ""  # email/username (admin/mgmt), emp_code/phone (teacher), roll_no (student)
    password: Optional[str] = ""    # password (admin/mgmt), PIN (teacher), DOB DDMMYYYY or parent phone (student)
    security_pin: Optional[str] = ""  # optional 4-digit PIN for admin
    grade: Optional[str] = "5-A"    # class/section for student login


BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(BACKEND_DIR, ".."))

NO_CACHE_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Pragma": "no-cache",
    "Expires": "0",
}

static_dir = os.path.join(BACKEND_DIR, "static")
os.makedirs(static_dir, exist_ok=True)
app.mount("/static", StaticFiles(directory=static_dir), name="static")

dist_assets = os.path.join(PROJECT_ROOT, "frontend", "dist", "assets")
if os.path.isdir(dist_assets):
    app.mount("/assets", StaticFiles(directory=dist_assets), name="assets")


def _file_contains_admin_title(path: str) -> bool:
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            head = f.read(600)
        return "Main Admin Team Control Center" in head
    except OSError:
        return False


def _resolve_marketing_website_path() -> Optional[str]:
    website_dir = os.path.join(PROJECT_ROOT, "website")
    candidates = [
        os.path.join(website_dir, "index.html"),
        os.path.join(website_dir, "index-v6.html"),
        os.path.join(website_dir, "index-v5.html"),
        os.path.join(website_dir, "index-v4.html"),
        os.path.join(website_dir, "index-v3.html"),
        os.path.join(website_dir, "index-v2.html"),
        os.path.join(website_dir, "index-v2_2.html"),
    ]
    for p in candidates:
        if os.path.isfile(p) and not _file_contains_admin_title(p):
            return p
    return None


def _resolve_admin_portal_path() -> Optional[str]:
    candidates = [
        os.path.join(PROJECT_ROOT, "website", "admin_portal.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v19.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v18.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v17.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v16.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v15.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v14.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v13.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v12.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v11.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v10.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v9.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v8.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v7.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v6.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v5.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v4.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v3.html"),
        os.path.join(PROJECT_ROOT, "website", "admin_portal-v2.html"),
        os.path.join(PROJECT_ROOT, "admin", "index.html"),
    ]
    for p in candidates:
        if os.path.isfile(p):
            return p
    return None


def _resolve_prototype_path() -> Optional[str]:
    proto_dir = os.path.join(PROJECT_ROOT, "prototype")
    candidates = [
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v33.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v32.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v31.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v30.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v29.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v28.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v27.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v26.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v25.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v24.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v23.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v22.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v21.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v20.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v19.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v18.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v17.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v16.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v15.html"),
        os.path.join(proto_dir, "shikshalite_offline_first_teacher_assessment_admin_dashboard-v14.html"),
    ]
    for p in candidates:
        if os.path.isfile(p):
            return p
    return None


def _resolve_bootstrap_dashboard_path() -> Optional[str]:
    candidates = [
        os.path.join(PROJECT_ROOT, "dashboard", "index.html"),
        os.path.join(BACKEND_DIR, "templates", "dashboard.html"),
    ]
    for p in candidates:
        if os.path.isfile(p):
            return p
    return None


def _html_file_response(path: str) -> FileResponse:
    headers = dict(NO_CACHE_HEADERS)
    headers["X-Served-File"] = os.path.relpath(path, PROJECT_ROOT)
    return FileResponse(path, media_type="text/html; charset=utf-8", headers=headers)


@app.get("/")
@app.get("/website")
@app.get("/website/")
def serve_website():
    website_path = _resolve_marketing_website_path()
    if website_path:
        return _html_file_response(website_path)
    idx_path = os.path.join(PROJECT_ROOT, "website", "index.html")
    if os.path.isfile(idx_path) and _file_contains_admin_title(idx_path):
        raise HTTPException(
            status_code=500,
            detail=(
                "website/index.html currently contains the Admin Portal HTML instead of the marketing site. "
                "Replace website/index.html with index-v2.html and keep admin_portal-v2.html as website/admin_portal.html."
            ),
        )
    raise HTTPException(
        status_code=404,
        detail=f"Marketing website not found. Expected website/index.html inside {PROJECT_ROOT}",
    )


@app.get("/admin")
@app.get("/admin/")
def serve_admin_website():
    admin_path = _resolve_admin_portal_path()
    if admin_path:
        return _html_file_response(admin_path)
    raise HTTPException(
        status_code=404,
        detail=f"Main Admin Portal not found. Expected website/admin_portal.html inside {PROJECT_ROOT}",
    )


@app.get("/dashboard")
@app.get("/dashboard/")
def serve_bootstrap_dashboard():
    bs_path = _resolve_bootstrap_dashboard_path()
    if bs_path:
        return _html_file_response(bs_path)
    raise HTTPException(
        status_code=404,
        detail=f"Bootstrap dashboard not found. Expected dashboard/index.html inside {PROJECT_ROOT}",
    )


@app.get("/app")
@app.get("/app/")
def serve_built_react_app():
    bs_path = _resolve_bootstrap_dashboard_path()
    if bs_path:
        return _html_file_response(bs_path)
    dist_index = os.path.join(PROJECT_ROOT, "frontend", "dist", "index.html")
    if os.path.isfile(dist_index):
        return _html_file_response(dist_index)
    raise HTTPException(
        status_code=404,
        detail="Dashboard not found. Place dashboard/index.html in project root or build frontend/dist.",
    )


@app.get("/prototype")
@app.get("/prototype/")
def serve_prototype():
    bs_path = _resolve_bootstrap_dashboard_path()
    if bs_path:
        return _html_file_response(bs_path)
    proto_path = _resolve_prototype_path()
    if proto_path:
        return _html_file_response(proto_path)
    raise HTTPException(
        status_code=404,
        detail=f"Dashboard / Prototype HTML not found inside {PROJECT_ROOT}",
    )



@app.get("/health")
def health_check():
    """Zero-downtime health endpoint for Render / cloud load balancers."""
    return {
        "status": "ok",
        "company": COMPANY_NAME,
        "product": PRODUCT_NAME,
        "neon_project": NEON_PROJECT_NAME,
        "database_provider": get_db_provider_label(),
        "realtime_clients": realtime_broker.active_count,
        "latest_event_id": realtime_broker.latest_event_id,
    }


@app.get("/api/v1/system/meta")
def get_system_meta():
    return {
        "company": COMPANY_NAME,
        "product": PRODUCT_NAME,
        "full_title": f"{PRODUCT_NAME} by {COMPANY_NAME}",
        "neon_project": NEON_PROJECT_NAME,
        "database_provider": get_db_provider_label(),
    }


@app.get("/api/v1/routes-check")
def check_frontend_routes():
    """Diagnostic endpoint to verify which HTML files /, /admin, and /prototype resolve to."""
    website_dir = os.path.join(PROJECT_ROOT, "website")
    website_files = sorted(os.listdir(website_dir)) if os.path.isdir(website_dir) else []
    idx_path = os.path.join(website_dir, "index.html")
    return {
        "backend_file": os.path.abspath(__file__),
        "project_root": PROJECT_ROOT,
        "website_files": website_files,
        "index_html_is_admin_portal": os.path.isfile(idx_path) and _file_contains_admin_title(idx_path),
        "resolved_root": _resolve_marketing_website_path(),
        "resolved_admin": _resolve_admin_portal_path(),
        "resolved_prototype": _resolve_prototype_path(),
        "resolved_bootstrap_dashboard": _resolve_bootstrap_dashboard_path(),
        "static_dir": os.path.join(BACKEND_DIR, "static"),
        "resolved_logins": {
            "admin": _resolve_login_page_path("admin"),
            "management": _resolve_login_page_path("management"),
            "teacher": _resolve_login_page_path("teacher"),
            "student": _resolve_login_page_path("student"),
        },
    }

def _resolve_login_page_path(role: str) -> Optional[str]:
    clean = (role or "").strip().lower()
    if clean not in ("admin", "management", "teacher", "student"):
        return None
    filename = f"login_{clean}.html"
    filename_v8 = f"login_{clean}-v8.html"
    filename_v7 = f"login_{clean}-v7.html"
    filename_v6 = f"login_{clean}-v6.html"
    filename_v5 = f"login_{clean}-v5.html"
    filename_v4 = f"login_{clean}-v4.html"
    filename_v3 = f"login_{clean}-v3.html"
    filename_v2 = f"login_{clean}-v2.html"
    candidates = [
        os.path.join(PROJECT_ROOT, "website", filename),
        os.path.join(PROJECT_ROOT, "website", filename_v8),
        os.path.join(PROJECT_ROOT, "website", filename_v7),
        os.path.join(PROJECT_ROOT, "website", filename_v6),
        os.path.join(PROJECT_ROOT, "website", filename_v5),
        os.path.join(PROJECT_ROOT, "website", filename_v4),
        os.path.join(PROJECT_ROOT, "website", filename_v3),
        os.path.join(PROJECT_ROOT, "website", filename_v2),
        os.path.join(PROJECT_ROOT, "website", "login", filename),
        os.path.join(PROJECT_ROOT, "login", filename),
    ]
    for p in candidates:
        if os.path.isfile(p):
            return p
    return None


@app.get("/login/admin")
@app.get("/login/admin/")
def serve_login_admin():
    p = _resolve_login_page_path("admin")
    if p:
        return _html_file_response(p)
    raise HTTPException(status_code=404, detail="Admin login page not found at website/login_admin.html")


@app.get("/login/management")
@app.get("/login/management/")
def serve_login_management():
    p = _resolve_login_page_path("management")
    if p:
        return _html_file_response(p)
    raise HTTPException(status_code=404, detail="Management login page not found at website/login_management.html")


@app.get("/login/teacher")
@app.get("/login/teacher/")
def serve_login_teacher():
    p = _resolve_login_page_path("teacher")
    if p:
        return _html_file_response(p)
    raise HTTPException(status_code=404, detail="Teacher login page not found at website/login_teacher.html")


@app.get("/login/student")
@app.get("/login/student/")
def serve_login_student():
    p = _resolve_login_page_path("student")
    if p:
        return _html_file_response(p)
    raise HTTPException(status_code=404, detail="Student login page not found at website/login_student.html")


# ---------- Role-Based Authentication API ----------

def _resolve_school_for_auth(cur, school_id: Optional[int], udise: Optional[str]):
    if school_id is not None:
        cur.execute("SELECT * FROM schools WHERE id = %s;", (school_id,))
        sc = cur.fetchone()
        if sc:
            return sc
    clean_u = re.sub(r"\D+", "", udise or "")
    if clean_u:
        cur.execute("SELECT * FROM schools WHERE udise = %s;", (clean_u,))
        sc = cur.fetchone()
        if sc:
            return sc
    sid = default_school_id(cur)
    if sid is not None:
        cur.execute("SELECT * FROM schools WHERE id = %s;", (sid,))
        return cur.fetchone()
    return None


def _create_auth_session(cur, role: str, school_id: Optional[int], subject_id: Optional[int], display_name: str, meta: dict) -> str:
    token = secrets.token_urlsafe(36)
    expires = datetime.now() + timedelta(days=7)
    cur.execute(
        """
        INSERT INTO auth_sessions (token, role, school_id, subject_id, display_name, meta, expires_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s);
        """,
        (token, role, school_id, subject_id, display_name[:160], Json(meta), expires),
    )
    return token


@app.get("/api/v1/auth/schools")
def list_auth_schools():
    """Lightweight school directory for Management, Teacher, and Student login pages."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "SELECT id, name, short_name, COALESCE(slug, '') AS slug, COALESCE(branch, '') AS branch, "
            "udise, school_type, status, COALESCE(logo_url, '') AS logo_url, "
            "COALESCE(primary_color, '#4f46e5') AS primary_color, COALESCE(welcome_message, '') AS welcome_message, "
            "COALESCE(is_default, FALSE) AS is_default "
            "FROM schools ORDER BY COALESCE(is_default, FALSE) DESC, id ASC;"
        )
        schools = []
        for r in cur.fetchall():
            d = dict(r)
            d["slug"] = d["slug"] or make_school_slug(d.get("short_name") or d.get("name") or "", d.get("udise") or "")
            d["login_urls"] = build_school_login_urls(d["slug"])
            cur.execute("SELECT label FROM classes WHERE school_id = %s ORDER BY grade_num ASC, section ASC;", (d["id"],))
            d["classes"] = [c["label"] for c in cur.fetchall()] or ["5-A"]
            schools.append(d)
        return schools
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/public/schools/{org_slug}")
def get_public_school_by_slug(org_slug: str):
    """Public branding & slug metadata used by /{org_slug}/login/{management|teacher|student} pages."""
    clean_slug = re.sub(r"[^a-z0-9-]+", "", (org_slug or "").strip().lower())
    if not clean_slug or clean_slug in RESERVED_SLUGS:
        raise HTTPException(status_code=404, detail="School login page not found.")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM schools WHERE LOWER(slug) = LOWER(%s) LIMIT 1;", (clean_slug,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"No school is configured for URL slug '{clean_slug}'.")
        s = serialize_school_row(row)
        return {
            "id": s["id"],
            "name": s["name"],
            "short_name": s["short_name"],
            "slug": s["slug"],
            "branch": s["branch"],
            "udise": s["udise"],
            "school_type": s["school_type"],
            "logo_url": s["logo_url"],
            "primary_color": s["primary_color"],
            "welcome_message": s["welcome_message"],
            "status": s["status"],
            "email_domain": s["email_domain"],
            "login_urls": s["login_urls"],
        }
    finally:
        cur.close()
        conn.close()


def _find_associated_schools_for_user(cur, role: str, auth_user: dict) -> list:
    """Return all active schools associated with this user across multi-school accounts (matched by email/mobile/username)."""
    if role == "admin":
        cur.execute(
            "SELECT id, name, short_name, COALESCE(slug, '') AS slug, COALESCE(branch, '') AS branch, "
            "udise, COALESCE(domain_email, '') AS domain_email, COALESCE(logo_url, '') AS logo_url, "
            "COALESCE(primary_color, '#4f46e5') AS primary_color, COALESCE(welcome_message, '') AS welcome_message "
            "FROM schools WHERE UPPER(COALESCE(status,'ACTIVE'))='ACTIVE' ORDER BY COALESCE(is_default, FALSE) DESC, id ASC;"
        )
        return [dict(r) for r in cur.fetchall()]
    email = (auth_user.get("email") or "").strip().lower()
    mobile = re.sub(r"\D+", "", auth_user.get("mobile") or "")
    last10 = mobile[-10:] if len(mobile) >= 10 else ""
    conds = ["u.id = %s"]
    params = [auth_user["id"]]
    if email:
        conds.append("LOWER(u.email) = %s")
        params.append(email)
    if last10:
        conds.append("RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, ''), '\\D', '', 'g'), 10) = %s")
        params.append(last10)
    cur.execute(
        f"""
        SELECT DISTINCT sc.id, sc.name, sc.short_name, COALESCE(sc.slug, '') AS slug,
               COALESCE(sc.branch, '') AS branch, sc.udise, COALESCE(sc.domain_email, '') AS domain_email,
               COALESCE(sc.logo_url, '') AS logo_url, COALESCE(sc.primary_color, '#4f46e5') AS primary_color,
               COALESCE(sc.welcome_message, '') AS welcome_message, u.subject_id, u.username
        FROM auth_users u
        JOIN schools sc ON sc.id = u.school_id
        WHERE u.role = %s AND u.is_active = TRUE AND UPPER(COALESCE(sc.status, 'ACTIVE')) = 'ACTIVE'
          AND ({' OR '.join(conds)})
        ORDER BY sc.id ASC;
        """,
        (role, *params),
    )
    return [dict(r) for r in cur.fetchall()]


def _resolve_school_from_domain_username(cur, ident: str):
    """If ident is user@school_domain, resolve the matching school row automatically."""
    if "@" not in (ident or ""):
        return None
    dom = ident.split("@", 1)[1].strip().lower()
    if not dom:
        return None
    cur.execute("SELECT * FROM schools ORDER BY id ASC;")
    for sc in cur.fetchall():
        sc_dom = extract_school_domain(sc.get("domain_email"), sc.get("slug") or "", sc.get("short_name") or "", sc.get("udise") or "")
        if sc_dom == dom:
            return sc
    return None


@app.post("/api/v1/auth/login")
def role_based_login(payload: AuthLoginRequest):
    role = (payload.role or "").strip().lower()
    if role not in ("admin", "management", "teacher", "student"):
        raise HTTPException(status_code=400, detail="Role must be admin, management, teacher, or student")

    ident = (payload.identifier or "").strip()
    secret = (payload.password or "").strip()

    conn = get_conn()
    cur = conn.cursor()
    try:
        seed_default_auth_accounts(cur)

        # 1. MAIN ADMIN LOGIN (by username, email, or registered mobile)
        if role == "admin":
            if not ident or not secret:
                raise HTTPException(status_code=400, detail="Enter Admin Username / Email / Mobile and Master Password.")
            ident_digits = re.sub(r"\D+", "", ident)
            last10 = ident_digits[-10:] if len(ident_digits) >= 10 else ""
            cur.execute(
                """
                SELECT * FROM auth_users
                WHERE role = 'admin' AND is_active = TRUE
                  AND (
                    LOWER(identifier) = LOWER(%s)
                    OR LOWER(COALESCE(username, '')) = LOWER(%s)
                    OR LOWER(COALESCE(email, '')) = LOWER(%s)
                    OR (%s != '' AND RIGHT(REGEXP_REPLACE(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = %s)
                  )
                LIMIT 1;
                """,
                (ident, ident, ident, last10, last10),
            )
            user = cur.fetchone()
            if not user or not verify_password(secret, user["password_hash"]):
                raise HTTPException(status_code=401, detail="Invalid Main Admin credentials.")
            expected_pin = (user.get("security_pin") or "").strip()
            provided_pin = (payload.security_pin or "").strip()
            if expected_pin and provided_pin and provided_pin != expected_pin:
                raise HTTPException(status_code=401, detail="Invalid 4-digit Admin Security PIN.")

            cur.execute("UPDATE auth_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = %s;", (user["id"],))
            meta = {
                "identifier": user["identifier"],
                "username": user.get("username") or user["identifier"],
                "email": user.get("email") or user["identifier"],
                "mobile": user.get("mobile") or "",
            }
            cur.execute("SELECT id, slug, short_name FROM schools WHERE UPPER(COALESCE(status,'ACTIVE'))='ACTIVE' ORDER BY COALESCE(is_default, FALSE) DESC, id ASC LIMIT 1;")
            def_sc = cur.fetchone()
            def_slug = (def_sc["slug"] if def_sc and def_sc.get("slug") else "school")
            token = _create_auth_session(cur, "admin", None, user["id"], user["display_name"] or "Main Admin", meta)
            conn.commit()
            return {
                "authenticated": True,
                "token": token,
                "role": "admin",
                "display_name": user["display_name"] or "ShikshaLite Main Admin",
                "school_id": def_sc["id"] if def_sc else None,
                "school_slug": def_slug,
                "school_name": f"{COMPANY_NAME} • {PRODUCT_NAME} Control",
                "requires_org_picker": False,
                "redirect_url": "/admin",
                "redirect_prototype": f"/{def_slug}/dashboard?role=management&auth_token={url_quote(token)}",
                "redirect_app_path": f"/{def_slug}/dashboard",
                "redirect_app_query": f"?role=management&auth_token={url_quote(token)}",
                "meta": meta,
            }

        # Resolve optional Custom URL Slug school lock (used when signing in on /{org_slug}/login/{role})
        slug_school = None
        clean_req_slug = re.sub(r"[^a-z0-9-]+", "", (payload.school_slug or "").strip().lower())
        if clean_req_slug:
            cur.execute("SELECT * FROM schools WHERE LOWER(slug) = LOWER(%s) LIMIT 1;", (clean_req_slug,))
            slug_school = cur.fetchone()
            if not slug_school:
                raise HTTPException(status_code=404, detail=f"No school found for custom URL slug '/{clean_req_slug}'.")
            if (slug_school.get("status") or "ACTIVE").upper() != "ACTIVE":
                raise HTTPException(status_code=403, detail=f"Access for {slug_school['short_name']} is currently paused by the Main Admin Team.")
        scoped_school_id = slug_school["id"] if slug_school else payload.school_id

        # 2. SCHOOL MANAGEMENT LOGIN (supports both /{slug}/login/management and generic /login/management)
        if role == "management":
            if not ident or not secret:
                raise HTTPException(status_code=400, detail="Enter your Management Username (e.g. principal@school-domain) and Password.")
            domain_school = _resolve_school_from_domain_username(cur, ident)
            if slug_school and domain_school and domain_school["id"] != slug_school["id"]:
                domain_school = None
            user = None

            cur.execute(
                """
                SELECT u.* FROM auth_users u
                WHERE u.role = 'management' AND u.is_active = TRUE
                  AND (LOWER(u.username) = LOWER(%s) OR LOWER(u.identifier) = LOWER(%s) OR LOWER(u.email) = LOWER(%s))
                  AND (%s IS NULL OR u.school_id = %s)
                ORDER BY u.id ASC;
                """,
                (ident, ident, ident, scoped_school_id, scoped_school_id),
            )
            for cand in cur.fetchall():
                if verify_password(secret, cand["password_hash"]):
                    user = cand
                    break

            target_local_school = slug_school or domain_school
            if not user and target_local_school:
                local_part = ident.split("@", 1)[0].strip().lower()
                cur.execute(
                    "SELECT * FROM auth_users WHERE role = 'management' AND school_id = %s AND is_active = TRUE ORDER BY id ASC;",
                    (target_local_school["id"],),
                )
                for cand in cur.fetchall():
                    c_local = (cand.get("username") or cand.get("identifier") or "").split("@", 1)[0].lower()
                    if (c_local == local_part or local_part in ("principal", "office", "admin")) and verify_password(secret, cand["password_hash"]):
                        user = cand
                        break

            if not user and not slug_school and (payload.school_id is not None or ident.lower() == "principal@school"):
                fallback_sc = _resolve_school_for_auth(cur, payload.school_id, payload.udise)
                if fallback_sc:
                    cur.execute(
                        "SELECT * FROM auth_users WHERE role = 'management' AND school_id = %s AND is_active = TRUE ORDER BY id ASC LIMIT 1;",
                        (fallback_sc["id"],),
                    )
                    cand = cur.fetchone()
                    if cand and verify_password(secret, cand["password_hash"]):
                        user = cand

            if not user:
                if slug_school:
                    raise HTTPException(status_code=401, detail=f"Invalid Management credentials for {slug_school['short_name']}.")
                raise HTTPException(status_code=401, detail="Invalid Management username (with school domain) or password.")

            cur.execute("SELECT * FROM schools WHERE id = %s;", (user["school_id"],))
            school = cur.fetchone()
            if not school:
                raise HTTPException(status_code=404, detail="Assigned school not found.")
            if (school.get("status") or "ACTIVE").upper() != "ACTIVE":
                raise HTTPException(status_code=403, detail=f"Access for {school['short_name']} is currently paused by the Main Admin Team.")

            sid = school["id"]
            s_slug = school.get("slug") or make_school_slug(school.get("short_name") or school.get("name") or "", school.get("udise") or "")
            cur.execute("UPDATE auth_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = %s;", (user["id"],))
            associated = _find_associated_schools_for_user(cur, "management", dict(user))
            meta = {
                "auth_user_id": user["id"],
                "identifier": user["identifier"],
                "username": user.get("username") or user["identifier"],
                "udise": school["udise"],
                "school_slug": s_slug,
                "domain_email": school.get("domain_email") or "",
                "associated_schools": associated,
            }
            token = _create_auth_session(cur, "management", sid, user.get("subject_id") or user["id"], user["display_name"], meta)
            conn.commit()
            return {
                "authenticated": True,
                "token": token,
                "role": "management",
                "display_name": user["display_name"],
                "school_id": sid,
                "school_slug": s_slug,
                "school_name": school["short_name"],
                "associated_schools": associated,
                "requires_org_picker": False if slug_school else (len(associated) > 1),
                "redirect_prototype": f"/{s_slug}/dashboard?role=management&auth_token={url_quote(token)}",
                "redirect_app_path": f"/{s_slug}/dashboard",
                "redirect_app_query": f"?role=management&auth_token={url_quote(token)}",
                "meta": meta,
            }

        # 3. TEACHER LOGIN (supports both /{slug}/login/teacher and generic /login/teacher)
        if role == "teacher":
            if not ident or not secret:
                raise HTTPException(status_code=400, detail="Enter your Teacher Username (e.g. t-01@school-domain) and Password.")
            domain_school = _resolve_school_from_domain_username(cur, ident)
            if slug_school and domain_school and domain_school["id"] != slug_school["id"]:
                domain_school = None
            user = None
            matched_teacher = None

            cur.execute(
                """
                SELECT u.* FROM auth_users u
                WHERE u.role = 'teacher' AND u.is_active = TRUE
                  AND (LOWER(u.username) = LOWER(%s) OR LOWER(u.identifier) = LOWER(%s) OR LOWER(u.email) = LOWER(%s))
                  AND (%s IS NULL OR u.school_id = %s)
                ORDER BY u.id ASC;
                """,
                (ident, ident, ident, scoped_school_id, scoped_school_id),
            )
            for cand in cur.fetchall():
                if verify_password(secret, cand["password_hash"]):
                    user = cand
                    break

            target_local_school = slug_school or domain_school
            if not user and target_local_school:
                local_part = ident.split("@", 1)[0].strip().lower()
                cur.execute(
                    "SELECT * FROM auth_users WHERE role = 'teacher' AND school_id = %s AND is_active = TRUE;",
                    (target_local_school["id"],),
                )
                for cand in cur.fetchall():
                    c_local = (cand.get("username") or cand.get("identifier") or "").split("@", 1)[0].lower()
                    if (c_local == local_part or c_local.replace("-", "") == local_part.replace("-", "")) and verify_password(secret, cand["password_hash"]):
                        user = cand
                        break

            if not user:
                digits = re.sub(r"\D+", "", ident)
                cur.execute(
                    "SELECT * FROM teachers WHERE (%s IS NULL OR school_id = %s) ORDER BY id ASC;",
                    (scoped_school_id, scoped_school_id),
                )
                for t_row in cur.fetchall():
                    t_code = (t_row.get("emp_code") or "").strip().lower()
                    t_ph = re.sub(r"\D+", "", t_row.get("phone") or "")
                    if ident.lower() == t_code or (digits and len(digits) >= 10 and t_ph.endswith(digits[-10:])):
                        cur.execute(
                            "SELECT * FROM auth_users WHERE role = 'teacher' AND school_id = %s AND subject_id = %s AND is_active = TRUE LIMIT 1;",
                            (t_row["school_id"], t_row["id"]),
                        )
                        cand = cur.fetchone()
                        if cand and (verify_password(secret, cand["password_hash"]) or hmac.compare_digest(secret, (t_row.get("login_pin") or "1234").strip())):
                            user = cand
                            matched_teacher = t_row
                            break

            if not user:
                if slug_school:
                    raise HTTPException(status_code=401, detail=f"Invalid Teacher credentials for {slug_school['short_name']}.")
                raise HTTPException(status_code=401, detail="Invalid Teacher username (with school domain) or password.")

            if not matched_teacher and user.get("subject_id"):
                cur.execute("SELECT * FROM teachers WHERE id = %s;", (user["subject_id"],))
                matched_teacher = cur.fetchone()

            cur.execute("SELECT * FROM schools WHERE id = %s;", (user["school_id"],))
            school = cur.fetchone()
            if not school:
                raise HTTPException(status_code=404, detail="Assigned school not found.")
            if (school.get("status") or "ACTIVE").upper() != "ACTIVE":
                raise HTTPException(status_code=403, detail=f"Access for {school['short_name']} is currently paused by the Main Admin Team.")

            sid = school["id"]
            s_slug = school.get("slug") or make_school_slug(school.get("short_name") or school.get("name") or "", school.get("udise") or "")
            cur.execute("UPDATE auth_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = %s;", (user["id"],))
            associated = _find_associated_schools_for_user(cur, "teacher", dict(user))
            meta = {
                "auth_user_id": user["id"],
                "username": user.get("username") or user["identifier"],
                "school_slug": s_slug,
                "teacher_id": matched_teacher["id"] if matched_teacher else user.get("subject_id"),
                "emp_code": matched_teacher["emp_code"] if matched_teacher else "",
                "subject": matched_teacher["subject"] if matched_teacher else "",
                "assigned_classes": matched_teacher["assigned_classes"] if matched_teacher else "",
                "associated_schools": associated,
            }
            sub_id = matched_teacher["id"] if matched_teacher else user.get("subject_id")
            dname = matched_teacher["full_name"] if matched_teacher else user["display_name"]
            token = _create_auth_session(cur, "teacher", sid, sub_id, dname, meta)
            conn.commit()
            return {
                "authenticated": True,
                "token": token,
                "role": "teacher",
                "display_name": dname,
                "school_id": sid,
                "school_slug": s_slug,
                "school_name": school["short_name"],
                "associated_schools": associated,
                "requires_org_picker": False if slug_school else (len(associated) > 1),
                "redirect_prototype": f"/{s_slug}/dashboard?role=teacher&auth_token={url_quote(token)}",
                "redirect_app_path": f"/{s_slug}/dashboard",
                "redirect_app_query": f"?role=teacher&auth_token={url_quote(token)}",
                "meta": meta,
            }

        # 4. STUDENT LOGIN (NO pre-login school or class selection — identified by username mapped to student email)
        if not ident or not secret:
            raise HTTPException(status_code=400, detail="Enter your Student Username (Email Address) and Password.")

        user = None
        stu_match = None

        cur.execute(
            """
            SELECT u.* FROM auth_users u
            WHERE u.role = 'student' AND u.is_active = TRUE
              AND (LOWER(u.username) = LOWER(%s) OR LOWER(u.email) = LOWER(%s) OR LOWER(u.identifier) = LOWER(%s))
              AND (%s IS NULL OR u.school_id = %s)
            ORDER BY u.id ASC;
            """,
            (ident, ident, ident, scoped_school_id, scoped_school_id),
        )
        for cand in cur.fetchall():
            pw_ok = verify_password(secret, cand["password_hash"])
            stu_row = None
            if cand.get("subject_id"):
                cur.execute("SELECT * FROM students WHERE id = %s AND COALESCE(erased, FALSE) = FALSE;", (cand["subject_id"],))
                stu_row = cur.fetchone()
            legacy_ok = False
            if not pw_ok and stu_row:
                secret_digits = re.sub(r"\D+", "", secret)
                dob_digits = re.sub(r"\D+", "", stu_row.get("dob") or "")
                phones = [re.sub(r"\D+", "", stu_row.get(c) or "") for c in ("father_phone", "mother_phone", "guardian_phone", "parent_phone")]
                phones = [p for p in phones if len(p) >= 4]
                if dob_digits and secret_digits == dob_digits:
                    legacy_ok = True
                elif secret_digits and any((len(secret_digits) >= 10 and p.endswith(secret_digits[-10:])) or (len(secret_digits) == 4 and p.endswith(secret_digits)) for p in phones):
                    legacy_ok = True
            if pw_ok or legacy_ok:
                user = cand
                stu_match = stu_row
                break

        if not user or not stu_match:
            if slug_school:
                raise HTTPException(status_code=401, detail=f"Invalid Student credentials for {slug_school['short_name']}.")
            raise HTTPException(status_code=401, detail="Invalid Student email username or password.")

        cur.execute("SELECT * FROM schools WHERE id = %s;", (user["school_id"],))
        school = cur.fetchone()
        if not school:
            raise HTTPException(status_code=404, detail="Assigned school not found.")
        if (school.get("status") or "ACTIVE").upper() != "ACTIVE":
            raise HTTPException(status_code=403, detail=f"Access for {school['short_name']} is currently paused by the Main Admin Team.")

        sid = school["id"]
        s_slug = school.get("slug") or make_school_slug(school.get("short_name") or school.get("name") or "", school.get("udise") or "")
        cur.execute("UPDATE auth_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = %s;", (user["id"],))
        associated = _find_associated_schools_for_user(cur, "student", dict(user))
        meta = {
            "auth_user_id": user["id"],
            "username": user.get("username") or user["identifier"],
            "school_slug": s_slug,
            "student_id": stu_match["id"],
            "roll_no": stu_match["roll_no"],
            "grade": stu_match["grade"],
            "associated_schools": associated,
        }
        token = _create_auth_session(cur, "student", sid, stu_match["id"], stu_match["full_name"], meta)
        conn.commit()
        return {
            "authenticated": True,
            "token": token,
            "role": "student",
            "display_name": stu_match["full_name"],
            "school_id": sid,
            "school_slug": s_slug,
            "school_name": school["short_name"],
            "grade": stu_match["grade"],
            "student_id": stu_match["id"],
            "associated_schools": associated,
            "requires_org_picker": False if slug_school else (len(associated) > 1),
            "redirect_prototype": f"/{s_slug}/dashboard?role=student&grade={url_quote(stu_match['grade'])}&student_id={stu_match['id']}&auth_token={url_quote(token)}",
            "redirect_app_path": f"/{s_slug}/dashboard",
            "redirect_app_query": f"?role=student&grade={url_quote(stu_match['grade'])}&student_id={stu_match['id']}&auth_token={url_quote(token)}",
            "meta": meta,
        }
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/auth/forgot-password/request")
def request_password_reset(payload: ForgotPasswordRequest):
    """
    Role-specific Forgot Password verification:
      - admin: registered mobile number OR email address
      - management / teacher: username with school domain OR registered mobile number
      - student: parent or guardian's mobile number OR email address
    """
    role = (payload.role or "").strip().lower()
    if role not in ("admin", "management", "teacher", "student"):
        raise HTTPException(status_code=400, detail="Invalid role.")
    ident = (payload.identifier or "").strip()
    if not ident:
        raise HTTPException(status_code=400, detail="Enter your recovery identifier.")

    digits = re.sub(r"\D+", "", ident)
    last10 = digits[-10:] if len(digits) >= 10 else ""

    conn = get_conn()
    cur = conn.cursor()
    try:
        seed_default_auth_accounts(cur)
        matched_user = None
        contact_used = ident
        fp_school_id = None
        clean_fp_slug = re.sub(r"[^a-z0-9-]+", "", (payload.school_slug or "").strip().lower())
        if clean_fp_slug and role != "admin":
            cur.execute("SELECT id, short_name FROM schools WHERE LOWER(slug) = LOWER(%s) LIMIT 1;", (clean_fp_slug,))
            fp_sc = cur.fetchone()
            if not fp_sc:
                raise HTTPException(status_code=404, detail=f"No school found for custom URL slug '/{clean_fp_slug}'.")
            fp_school_id = fp_sc["id"]

        if role == "admin":
            cur.execute(
                """
                SELECT * FROM auth_users
                WHERE role = 'admin' AND is_active = TRUE
                  AND (
                    LOWER(COALESCE(email, '')) = LOWER(%s)
                    OR LOWER(identifier) = LOWER(%s)
                    OR (%s != '' AND RIGHT(REGEXP_REPLACE(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = %s)
                  )
                LIMIT 1;
                """,
                (ident, ident, last10, last10),
            )
            matched_user = cur.fetchone()
            if not matched_user:
                raise HTTPException(status_code=404, detail="No Admin account matched that registered mobile number or email address.")

        elif role in ("management", "teacher"):
            cur.execute(
                """
                SELECT * FROM auth_users
                WHERE role = %s AND is_active = TRUE
                  AND (%s IS NULL OR school_id = %s)
                  AND (
                    LOWER(COALESCE(username, '')) = LOWER(%s)
                    OR LOWER(identifier) = LOWER(%s)
                    OR (%s != '' AND RIGHT(REGEXP_REPLACE(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = %s)
                  )
                ORDER BY id ASC LIMIT 1;
                """,
                (role, fp_school_id, fp_school_id, ident, ident, last10, last10),
            )
            matched_user = cur.fetchone()
            if not matched_user:
                raise HTTPException(
                    status_code=404,
                    detail=f"No {role.title()} account matched that school-domain username or registered mobile number.",
                )

        else:
            cur.execute(
                """
                SELECT u.* FROM auth_users u
                LEFT JOIN students s ON s.id = u.subject_id
                WHERE u.role = 'student' AND u.is_active = TRUE
                  AND (%s IS NULL OR u.school_id = %s)
                  AND (
                    LOWER(COALESCE(u.parent_email, '')) = LOWER(%s)
                    OR LOWER(COALESCE(s.parent_email, '')) = LOWER(%s)
                    OR LOWER(COALESCE(u.email, '')) = LOWER(%s)
                    OR (%s != '' AND (
                        RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, ''), '\\D', '', 'g'), 10) = %s
                        OR RIGHT(REGEXP_REPLACE(COALESCE(s.father_phone, ''), '\\D', '', 'g'), 10) = %s
                        OR RIGHT(REGEXP_REPLACE(COALESCE(s.mother_phone, ''), '\\D', '', 'g'), 10) = %s
                        OR RIGHT(REGEXP_REPLACE(COALESCE(s.guardian_phone, ''), '\\D', '', 'g'), 10) = %s
                        OR RIGHT(REGEXP_REPLACE(COALESCE(s.parent_phone, ''), '\\D', '', 'g'), 10) = %s
                    ))
                  )
                ORDER BY u.id ASC LIMIT 1;
                """,
                (fp_school_id, fp_school_id, ident, ident, ident, last10, last10, last10, last10, last10, last10),
            )
            matched_user = cur.fetchone()
            if not matched_user:
                raise HTTPException(
                    status_code=404,
                    detail="No Student account matched that parent/guardian mobile number or email address.",
                )

        otp_code = f"{secrets.randbelow(900000) + 100000}"
        reset_token = secrets.token_urlsafe(32)
        expires_at = datetime.now() + timedelta(minutes=15)

        cur.execute(
            """
            INSERT INTO password_reset_tokens (auth_user_id, role, contact_used, otp_code, reset_token, expires_at, used)
            VALUES (%s, %s, %s, %s, %s, %s, FALSE);
            """,
            (matched_user["id"], role, contact_used[:160], otp_code, reset_token, expires_at),
        )
        school_name = f"{COMPANY_NAME} • {PRODUCT_NAME} Control"
        if matched_user.get("school_id"):
            cur.execute("SELECT short_name FROM schools WHERE id = %s;", (matched_user["school_id"],))
            sc = cur.fetchone()
            if sc:
                school_name = sc["short_name"]
        conn.commit()
        return {
            "ok": True,
            "reset_token": reset_token,
            "role": role,
            "display_name": matched_user["display_name"],
            "username": matched_user.get("username") or matched_user["identifier"],
            "school_name": school_name,
            "masked_contact": mask_contact(contact_used),
            "expires_in_minutes": 15,
            "local_verification_code": otp_code,
        }
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/auth/forgot-password/reset")
def complete_password_reset(payload: ForgotPasswordReset):
    tok = (payload.reset_token or "").strip()
    otp = (payload.otp_code or "").strip()
    new_pw = (payload.new_password or "").strip()
    if len(new_pw) < 4:
        raise HTTPException(status_code=400, detail="New password must be at least 4 characters.")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            SELECT * FROM password_reset_tokens
            WHERE reset_token = %s AND used = FALSE AND expires_at > CURRENT_TIMESTAMP
            LIMIT 1;
            """,
            (tok,),
        )
        rec = cur.fetchone()
        if not rec or not hmac.compare_digest(otp, str(rec["otp_code"])):
            raise HTTPException(status_code=400, detail="Invalid or expired verification code.")

        cur.execute("SELECT * FROM auth_users WHERE id = %s;", (rec["auth_user_id"],))
        user = cur.fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Account no longer exists.")

        new_hash = hash_password(new_pw)
        cur.execute(
            "UPDATE auth_users SET password_hash = %s, updated_at = CURRENT_TIMESTAMP WHERE id = %s;",
            (new_hash, user["id"]),
        )
        if user["role"] == "teacher" and user.get("subject_id"):
            cur.execute("UPDATE teachers SET login_pin = %s WHERE id = %s;", (new_pw[:20], user["subject_id"]))
        cur.execute("UPDATE password_reset_tokens SET used = TRUE WHERE id = %s;", (rec["id"],))
        conn.commit()
        return {
            "reset": True,
            "role": user["role"],
            "username": user.get("username") or user["identifier"],
            "message": "Password updated successfully. You can now sign in with your new password.",
        }
    finally:
        cur.close()
        conn.close()


def _hydrate_student_session(cur, d: dict) -> dict:
    """Always hydrate student, teacher, and management sessions with live DB names, class assignments & role-scoped passport photos."""
    role = str(d.get("role") or "").strip().lower()
    sub_id = d.get("subject_id")
    d.setdefault("photo_data", "")

    if role == "student" and sub_id:
        cur.execute(
            "SELECT st.id, st.school_id, st.roll_no, st.full_name, st.grade, COALESCE(st.photo_data, '') AS photo_data, "
            "COALESCE(sc.short_name, sc.name, '') AS live_school_name "
            "FROM students st LEFT JOIN schools sc ON sc.id = st.school_id "
            "WHERE st.id = %s;",
            (sub_id,),
        )
        stu = cur.fetchone()
        if stu:
            meta = dict(d.get("meta") if isinstance(d.get("meta"), dict) else {})
            meta.update({
                "student_id": stu["id"],
                "roll_no": stu["roll_no"],
                "grade": stu["grade"],
            })
            d["meta"] = meta
            d["school_id"] = stu["school_id"]
            d["display_name"] = stu["full_name"]
            d["grade"] = stu["grade"]
            d["student_id"] = stu["id"]
            d["photo_data"] = stu["photo_data"] or ""
            if stu.get("live_school_name"):
                d["school_name"] = stu["live_school_name"]
    elif role == "teacher" and sub_id:
        cur.execute(
            "SELECT id, school_id, emp_code, full_name, subject, assigned_classes, primary_class_section, "
            "is_primary_teacher, is_subject_teacher, COALESCE(is_sub_coordinator, FALSE) AS is_sub_coordinator, "
            "experience_years, education, email, phone, "
            "COALESCE(photo_data, '') AS photo_data "
            "FROM teachers WHERE id = %s;",
            (sub_id,),
        )
        tr = cur.fetchone()
        if tr:
            meta = dict(d.get("meta") if isinstance(d.get("meta"), dict) else {})
            meta.update({
                "teacher_id": tr["id"],
                "emp_code": tr["emp_code"],
                "subject": tr["subject"],
                "assigned_classes": tr["assigned_classes"],
                "primary_class_section": tr["primary_class_section"],
                "is_primary_teacher": bool(tr["is_primary_teacher"]),
                "is_subject_teacher": True if tr["is_subject_teacher"] is None else bool(tr["is_subject_teacher"]),
                "is_sub_coordinator": bool(tr.get("is_sub_coordinator")),
                "experience_years": tr["experience_years"],
                "education": tr["education"],
                "email": tr["email"],
                "phone": tr["phone"],
            })
            d["meta"] = meta
            d["school_id"] = tr["school_id"]
            d["display_name"] = tr["full_name"]
            d["photo_data"] = tr["photo_data"] or ""
    elif role == "management" and d.get("school_id"):
        mg = None
        if sub_id:
            cur.execute(
                "SELECT id, full_name, designation, COALESCE(photo_data, '') AS photo_data "
                "FROM management_members WHERE id = %s AND school_id = %s LIMIT 1;",
                (sub_id, d["school_id"]),
            )
            mg = cur.fetchone()
        if not mg:
            cur.execute(
                "SELECT id, full_name, designation, COALESCE(photo_data, '') AS photo_data "
                "FROM management_members WHERE school_id = %s ORDER BY id ASC LIMIT 1;",
                (d["school_id"],),
            )
            mg = cur.fetchone()
        if mg:
            d["subject_id"] = mg["id"]
            d["display_name"] = mg["full_name"]
            d["photo_data"] = mg["photo_data"] or ""
            meta = dict(d.get("meta") if isinstance(d.get("meta"), dict) else {})
            meta["management_member_id"] = mg["id"]
            meta["designation"] = mg["designation"] or "Principal"
            meta["management_tier"] = _classify_management_tier(mg["designation"] or "")
            d["meta"] = meta
    if d.get("school_id"):
        cur.execute("SELECT slug, short_name FROM schools WHERE id = %s;", (d["school_id"],))
        sc_info = cur.fetchone()
        if sc_info:
            d["school_slug"] = sc_info["slug"] or ""
            if not d.get("school_name"):
                d["school_name"] = sc_info["short_name"] or ""
    else:
        d.setdefault("school_slug", "")
    return d


@app.get("/api/v1/auth/me")
def get_current_auth_session(authorization: Optional[str] = Header(default=None)):
    token = ""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Missing session token")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "SELECT s.token, s.role, s.school_id, s.subject_id, s.display_name, s.meta, s.expires_at, "
            "COALESCE(sc.short_name, sc.name, '') AS school_name "
            "FROM auth_sessions s "
            "LEFT JOIN schools sc ON sc.id = s.school_id "
            "WHERE s.token = %s AND s.expires_at > CURRENT_TIMESTAMP;",
            (token,),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=401, detail="Session expired or invalid")
        d = dict(row)
        d["role"] = str(d.get("role") or "").strip().lower()
        d["meta"] = d.get("meta") if isinstance(d.get("meta"), dict) else {}
        d = _hydrate_student_session(cur, d)
        d["expires_at"] = d["expires_at"].isoformat() if d.get("expires_at") else ""
        return d
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/auth/logout")
def logout_auth_session(authorization: Optional[str] = Header(default=None)):
    token = ""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    if token:
        conn = get_conn()
        cur = conn.cursor()
        try:
            cur.execute("DELETE FROM auth_sessions WHERE token = %s;", (token,))
            conn.commit()
        finally:
            cur.close()
            conn.close()
    return {"logged_out": True}

# ---------- Server-Side FastAPI Role & Session Authorization Dependencies ----------

def _lookup_session_by_bearer(authorization: Optional[str]) -> Optional[dict]:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization[7:].strip()
    if not token:
        return None
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "SELECT s.token, s.role, s.school_id, s.subject_id, s.display_name, s.meta, s.expires_at, "
            "COALESCE(sc.short_name, sc.name, '') AS school_name "
            "FROM auth_sessions s "
            "LEFT JOIN schools sc ON sc.id = s.school_id "
            "WHERE s.token = %s AND s.expires_at > CURRENT_TIMESTAMP;",
            (token,),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=401, detail="Session expired or invalid. Please sign in again.")
        d = dict(row)
        d["role"] = str(d.get("role") or "").strip().lower()
        d["meta"] = d.get("meta") if isinstance(d.get("meta"), dict) else {}
        return _hydrate_student_session(cur, d)
    finally:
        cur.close()
        conn.close()


def get_optional_session(authorization: Optional[str] = Header(default=None)) -> Optional[dict]:
    """Resolves Bearer session if provided; rejects invalid/expired Bearer tokens with 401."""
    return _lookup_session_by_bearer(authorization)


def get_current_session(authorization: Optional[str] = Header(default=None)) -> dict:
    """Requires a valid active Bearer session token."""
    session = _lookup_session_by_bearer(authorization)
    if not session:
        raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
    return session


def require_roles(*allowed_roles: str):
    """FastAPI dependency factory enforcing authenticated role membership."""
    allowed = {r.strip().lower() for r in allowed_roles}

    def _dependency(session: dict = Depends(get_current_session)) -> dict:
        if session["role"] not in allowed:
            raise HTTPException(
                status_code=403,
                detail=f"Forbidden: role '{session['role']}' does not have permission for this action.",
            )
        return session

    return _dependency


@app.get("/api/v1/realtime/status")
def realtime_status(session: dict = Depends(get_current_session)):
    return {
        "connected": True,
        "active_clients": realtime_broker.active_count,
        "latest_event_id": realtime_broker.latest_event_id,
        "role": session["role"],
        "school_id": session.get("school_id"),
    }


@app.get("/api/v1/realtime/stream")
async def realtime_event_stream(
    request: Request,
    token: Optional[str] = None,
    school_id: Optional[int] = None,
    since: int = 0,
    authorization: Optional[str] = Header(default=None),
):
    """
    Authenticated Server-Sent Events (SSE) stream.
    Instantly pushes updates from Admin, Management, Teachers & Students across all connected devices.
    """
    auth_header = authorization
    if not auth_header and token:
        auth_header = f"Bearer {token.strip()}"
    session = _lookup_session_by_bearer(auth_header)
    if not session:
        raise HTTPException(status_code=401, detail="Authentication required for real-time sync stream.")

    role = session["role"]
    effective_school_id = None if role == "admin" else (session.get("school_id") or school_id)

    last_id_hdr = request.headers.get("last-event-id")
    if last_id_hdr and last_id_hdr.isdigit():
        since = max(since, int(last_id_hdr))

    sub_id, queue = realtime_broker.subscribe(role=role, school_id=effective_school_id)

    async def event_generator():
        try:
            hello = json.dumps({
                "connected": True,
                "role": role,
                "school_id": effective_school_id,
                "active_clients": realtime_broker.active_count,
                "latest_event_id": realtime_broker.latest_event_id,
            })
            yield f"event: connected\ndata: {hello}\n\n"

            if since > 0:
                missed = []
                try:
                    conn = get_conn()
                    cur = conn.cursor()
                    try:
                        if role == "admin":
                            cur.execute(
                                "SELECT id, school_id, domain, method, path, actor_role, TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI:SS') AS ts "
                                "FROM realtime_events WHERE id > %s ORDER BY id ASC LIMIT 50;",
                                (since,),
                            )
                        else:
                            cur.execute(
                                "SELECT id, school_id, domain, method, path, actor_role, TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI:SS') AS ts "
                                "FROM realtime_events WHERE id > %s AND (school_id IS NULL OR school_id = %s) ORDER BY id ASC LIMIT 50;",
                                (since, effective_school_id),
                            )
                        missed = [dict(r) for r in cur.fetchall()]
                    finally:
                        cur.close()
                        conn.close()
                except Exception:
                    missed = []
                for ev in missed:
                    yield f"id: {ev['id']}\nevent: sync\ndata: {json.dumps(ev)}\n\n"

            while True:
                if await request.is_disconnected():
                    break
                try:
                    ev = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield f"id: {ev['id']}\nevent: sync\ndata: {json.dumps(ev)}\n\n"
                except asyncio.TimeoutError:
                    yield f": heartbeat {datetime.now().isoformat(timespec='seconds')}\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            realtime_broker.unsubscribe(sub_id)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )




def enforce_school_scope(session: Optional[dict], target_school_id: Optional[int]) -> Optional[int]:
    """Ensure non-admin sessions stay locked to their assigned school tenant."""
    if not session or session.get("role") == "admin":
        return target_school_id
    sess_sid = session.get("school_id")
    if sess_sid is None:
        return target_school_id
    if target_school_id is not None and int(target_school_id) != int(sess_sid):
        raise HTTPException(status_code=403, detail="Forbidden: cannot access another school's records.")
    return int(sess_sid)


def get_student_scope(cur, session: Optional[dict]):
    """Return (student_id, live_grade) for authenticated student sessions; (None, None) otherwise."""
    if not session or session.get("role") != "student":
        return None, None
    stu_id = session.get("subject_id") or (session.get("meta") or {}).get("student_id")
    if not stu_id:
        raise HTTPException(status_code=403, detail="Student session is missing a linked student record.")
    cur.execute("SELECT id, grade, school_id FROM students WHERE id = %s;", (stu_id,))
    stu = cur.fetchone()
    if not stu:
        raise HTTPException(status_code=404, detail="Logged-in student record not found.")
    return int(stu["id"]), stu["grade"]


def resolve_effective_view(requested_view: str, session: Optional[dict]) -> str:
    """Allow view switching ONLY for admin and management users; lock teachers and students to their signed-in role."""
    if session and session.get("role") in ("teacher", "student"):
        return session["role"]
    clean = (requested_view or "management").strip().lower()
    return clean if clean in ("management", "teacher", "student") else "management"


def resolve_tracked_actor(
    session: Optional[dict],
    actor_view: Optional[str] = None,
    force_role: Optional[str] = None,
    force_actor_name: Optional[str] = None,
    force_actor_id: Optional[int] = None,
):
    """Return (actor_role, actor_id, actor_name) ONLY for teacher or student actions; None for admin/management."""
    if session and session.get("role") in ("teacher", "student"):
        role = session["role"]
        aid = session.get("subject_id")
        aname = force_actor_name if force_actor_name is not None else (session.get("display_name") or role.title())
        return role, aid, str(aname)[:160]
    if force_role in ("teacher", "student"):
        return force_role, force_actor_id, str(force_actor_name or force_role.title())[:160]
    clean_av = (actor_view or "").strip().lower()
    if clean_av in ("teacher", "student"):
        if force_actor_name:
            aname = force_actor_name
        elif session and session.get("display_name"):
            aname = f"{session.get('display_name')} ({clean_av.title()} View)"
        else:
            aname = clean_av.title()
        return clean_av, force_actor_id, str(aname)[:160]
    return None


def record_activity_log(
    cur,
    school_id: Optional[int],
    session: Optional[dict],
    action_type: str,
    module: str,
    description: str,
    grade: str = "",
    target_name: str = "",
    actor_view: Optional[str] = None,
    force_role: Optional[str] = None,
    force_actor_name: Optional[str] = None,
    force_actor_id: Optional[int] = None,
):
    """Persist a Teacher or Student change/entry/addition/deletion into activity_logs with date & time."""
    resolved = resolve_tracked_actor(
        session,
        actor_view=actor_view,
        force_role=force_role,
        force_actor_name=force_actor_name,
        force_actor_id=force_actor_id,
    )
    if not resolved:
        return
    actor_role, actor_id, actor_name = resolved
    clean_action = (action_type or "UPDATE").strip().upper()
    if clean_action not in ("ADD", "UPDATE", "DELETE", "ENTRY"):
        clean_action = "UPDATE"
    now_dt = datetime.now()
    cur.execute(
        """
        INSERT INTO activity_logs (
            school_id, actor_role, actor_id, actor_name, action_type, module,
            grade, target_name, description, logged_date, logged_time
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s);
        """,
        (
            school_id,
            actor_role,
            actor_id,
            clean_text(actor_name, 160),
            clean_action,
            clean_text(module, 60),
            clean_text(grade, 40),
            clean_text(target_name, 160),
            str(description or "").strip()[:1000],
            now_dt.strftime("%Y-%m-%d"),
            now_dt.strftime("%I:%M:%S %p"),
        ),
    )


@app.post("/api/v1/auth/switch-school")
def switch_authenticated_school(payload: SwitchSchoolRequest, session: dict = Depends(get_current_session)):
    """Allow multi-school users (Management, Teacher, Student, or Admin) to switch their active school seamlessly."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM schools WHERE id = %s;", (payload.school_id,))
        target_school = cur.fetchone()
        if not target_school:
            raise HTTPException(status_code=404, detail="Target school not found.")
        if (target_school.get("status") or "ACTIVE").upper() != "ACTIVE":
            raise HTTPException(status_code=403, detail="Target school is suspended.")

        role = session["role"]
        if role != "admin":
            assoc = (session.get("meta") or {}).get("associated_schools") or []
            matched_entry = next((s for s in assoc if int(s["id"]) == int(payload.school_id)), None)
            if not matched_entry:
                raise HTTPException(status_code=403, detail="You are not associated with the selected school.")
            new_sub_id = matched_entry.get("subject_id") or session.get("subject_id")
            cur.execute(
                "UPDATE auth_sessions SET school_id = %s, subject_id = %s, meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('school_slug', %s) WHERE token = %s;",
                (payload.school_id, new_sub_id, target_school.get("slug") or "", session["token"]),
            )
        else:
            cur.execute(
                "UPDATE auth_sessions SET school_id = %s, meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('school_slug', %s) WHERE token = %s;",
                (payload.school_id, target_school.get("slug") or "", session["token"]),
            )
        conn.commit()
        t_slug = target_school.get("slug") or make_school_slug(target_school["short_name"], target_school["udise"])
        return {
            "switched": True,
            "school_id": payload.school_id,
            "school_slug": t_slug,
            "school_name": target_school["short_name"],
            "dashboard_path": f"/{t_slug}/dashboard",
        }
    finally:
        cur.close()
        conn.close()



# ---------- Classes & Personalised Sections ----------

@app.get("/api/v1/classes")
def list_classes(school_id: Optional[int] = None):
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        if sid is not None:
            seed_default_classes(cur, sid)
            conn.commit()
        cur.execute(
            "SELECT * FROM classes WHERE school_id = %s ORDER BY grade_num ASC, section ASC;",
            (sid,),
        )
        return cur.fetchall()
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/classes")
def add_class(payload: ClassCreate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    if not (1 <= payload.grade_num <= 20):
        raise HTTPException(status_code=400, detail="Class/Year number must be between 1 and 20")
    section = " ".join(payload.section.split())[:30]
    if not section:
        raise HTTPException(status_code=400, detail="Section name is required")
    prog_lvl = clean_text(payload.program_level or ("PU" if payload.grade_num in (11, 12) else ("DEGREE" if payload.grade_num >= 13 else "SCHOOL")), 20).upper()
    if prog_lvl not in ("SCHOOL", "PU", "DEGREE"):
        prog_lvl = "SCHOOL"
    stream = clean_text(payload.stream, 60)
    comb = clean_text(payload.combination, 80)
    sem_no = int(payload.semester_no or (payload.grade_num - 12 if payload.grade_num >= 13 else 0))
    custom_lbl = clean_text(payload.custom_label, 60)
    label = (custom_lbl or f"{payload.grade_num}-{section}")[:60]

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = payload.school_id if payload.school_id is not None else default_school_id(cur)
        cur.execute(
            """
            INSERT INTO classes (school_id, grade_num, section, label, program_level, stream, combination, semester_no)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *;
            """,
            (sid, payload.grade_num, section, label, prog_lvl, stream, comb, sem_no),
        )
        created = cur.fetchone()
        seed_default_tests_and_subjects(cur, sid, label)
        record_activity_log(cur, sid, session, "ADD", "Classes", f"Added Class {label}", grade=label, target_name=f"Class {label}", actor_view=x_actor_view)
        conn.commit()
        return created
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail=f"Class {label} already exists in this school")
    except psycopg2.errors.ForeignKeyViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="School not found")
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/classes/{class_id}")
def delete_class(class_id: int, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM classes WHERE id = %s;", (class_id,))
        cls = cur.fetchone()
        if not cls:
            raise HTTPException(status_code=404, detail="Class not found")
        cur.execute(
            "SELECT COUNT(*) AS cnt FROM students WHERE school_id = %s AND grade = %s;",
            (cls["school_id"], cls["label"]),
        )
        if cur.fetchone()["cnt"] > 0:
            raise HTTPException(
                status_code=400,
                detail=f"Move or delete students in Class {cls['label']} before deleting this section",
            )
        cur.execute("DELETE FROM subjects WHERE school_id = %s AND grade = %s;", (cls["school_id"], cls["label"]))
        cur.execute("DELETE FROM tests WHERE school_id = %s AND grade = %s;", (cls["school_id"], cls["label"]))
        cur.execute("DELETE FROM whatsapp_groups WHERE school_id = %s AND grade = %s;", (cls["school_id"], cls["label"]))
        cur.execute("DELETE FROM classes WHERE id = %s;", (class_id,))
        record_activity_log(cur, cls["school_id"], session, "DELETE", "Classes", f"Deleted Class {cls['label']}", grade=cls["label"], target_name=f"Class {cls['label']}", actor_view=x_actor_view)
        conn.commit()
        return {"deleted": True, "id": class_id, "label": cls["label"]}
    finally:
        cur.close()
        conn.close()


# ---------- Tests CRUD (User-Defined) ----------

@app.get("/api/v1/tests")
def list_tests(school_id: Optional[int] = None, grade: str = "5-A"):
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        cur.execute(
            "SELECT * FROM tests WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (sid, grade.strip()),
        )
        return cur.fetchall()
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/tests")
def create_test(payload: TestCreate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    name = " ".join(payload.name.split())[:120]
    grade = " ".join((payload.grade or "5-A").split())[:40] or "5-A"
    test_date = (payload.test_date or "").strip()[:30]
    if len(name) < 1:
        raise HTTPException(status_code=400, detail="Test name is required")

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = payload.school_id if payload.school_id is not None else default_school_id(cur)
        cur.execute(
            """
            INSERT INTO tests (school_id, grade, name, test_date)
            VALUES (%s, %s, %s, %s)
            RETURNING *;
            """,
            (sid, grade, name, test_date),
        )
        row = cur.fetchone()
        if test_date and re.fullmatch(r"\d{4}-\d{2}-\d{2}", test_date):
            grp = ensure_and_sync_whatsapp_group(cur, sid, grade)
            cur.execute(
                """
                INSERT INTO calendar_events (
                    school_id, grade, event_type, title, description, event_date,
                    remind_days_before, whatsapp_group_id, created_by
                )
                VALUES (%s, %s, 'EXAM', %s, %s, %s, 1, %s, 'Exam Scheduler');
                """,
                (sid, grade, f"{name} (Class {grade})", f"Scheduled exam for Class {grade}.", test_date, grp["id"]),
            )
        record_activity_log(cur, sid, session, "ADD", "Reports & Marks", f"Added test '{name}'{' on ' + test_date if test_date else ''} for Class {grade}", grade=grade, target_name=name, actor_view=x_actor_view)
        conn.commit()
        return row
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail=f"Test '{name}' already exists in Class {grade}")
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/tests/{test_id}")
def update_test(test_id: int, payload: TestUpdate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    data = fields_set(payload)
    sets, values = [], []
    if "name" in data:
        name = " ".join((data["name"] or "").split())[:120]
        if not name:
            raise HTTPException(status_code=400, detail="Test name is required")
        sets.append("name = %s")
        values.append(name)
    if "test_date" in data:
        sets.append("test_date = %s")
        values.append((data["test_date"] or "").strip()[:30])
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            f"UPDATE tests SET {', '.join(sets)} WHERE id = %s RETURNING *;",
            (*values, test_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Test not found")
        record_activity_log(cur, updated["school_id"], session, "UPDATE", "Reports & Marks", f"Updated test '{updated['name']}' in Class {updated['grade']}", grade=updated["grade"], target_name=updated["name"], actor_view=x_actor_view)
        conn.commit()
        return updated
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="A test with this name already exists in this class")
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/tests/{test_id}")
def delete_test(
    test_id: int,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM tests WHERE id = %s;", (test_id,))
        existing = cur.fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Exam / Test not found")
        enforce_school_scope(session, existing["school_id"])
        cur.execute("DELETE FROM student_marks WHERE test_id = %s;", (test_id,))
        cur.execute("DELETE FROM student_test_remarks WHERE test_id = %s;", (test_id,))
        cur.execute("UPDATE teacher_reviews SET test_id = NULL WHERE test_id = %s;", (test_id,))
        cur.execute("DELETE FROM tests WHERE id = %s RETURNING *;", (test_id,))
        deleted = cur.fetchone()
        record_activity_log(
            cur, deleted["school_id"], session, "DELETE", "Reports & Marks",
            f"Deleted exam/test '{deleted['name']}' from {deleted['grade']}",
            grade=deleted["grade"], target_name=deleted["name"], actor_view=x_actor_view,
        )
        conn.commit()
        return {"deleted": True, "id": test_id}
    finally:
        cur.close()
        conn.close()


# ---------- Subjects CRUD (User-Defined) ----------

@app.get("/api/v1/subjects")
def list_subjects(school_id: Optional[int] = None, grade: str = "5-A"):
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        cur.execute(
            "SELECT * FROM subjects WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (sid, grade.strip()),
        )
        rows = cur.fetchall()
        for r in rows:
            r["default_total_marks"] = float(r["default_total_marks"])
        return rows
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/subjects")
def create_subject(payload: SubjectCreate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    name = " ".join(payload.name.split())[:100]
    grade = " ".join((payload.grade or "5-A").split())[:40] or "5-A"
    if not name:
        raise HTTPException(status_code=400, detail="Subject name is required")
    if payload.default_total_marks <= 0 or payload.default_total_marks > 10000:
        raise HTTPException(status_code=400, detail="Total marks must be greater than 0")

    sub_code = clean_text(payload.subject_code, 30).upper()
    sub_type = clean_text(payload.subject_type or "CORE", 30).upper()
    if sub_type not in ("CORE", "LANGUAGE", "LAB_PRACTICAL", "ELECTIVE", "SEC_SKILL", "AECC", "PROJECT"):
        sub_type = "CORE"
    credits_v = max(0.0, min(20.0, float(payload.credits or 0)))
    imax = max(0.0, float(payload.internal_max or 0))
    emax = float(payload.external_max) if payload.external_max is not None else max(0.0, float(payload.default_total_marks) - imax)
    stream_v = clean_text(payload.stream, 60)

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = payload.school_id if payload.school_id is not None else default_school_id(cur)
        cur.execute(
            """
            INSERT INTO subjects (school_id, grade, name, default_total_marks, subject_code, subject_type, credits, internal_max, external_max, stream)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *;
            """,
            (sid, grade, name, payload.default_total_marks, sub_code, sub_type, credits_v, imax, emax, stream_v),
        )
        row = cur.fetchone()
        row["default_total_marks"] = float(row["default_total_marks"])
        row["credits"] = float(row.get("credits") or 0)
        row["internal_max"] = float(row.get("internal_max") or 0)
        row["external_max"] = float(row.get("external_max") or row["default_total_marks"])
        record_activity_log(cur, sid, session, "ADD", "Reports & Marks", f"Added subject '{name}' (Total: {row['default_total_marks']}) for Class {grade}", grade=grade, target_name=name, actor_view=x_actor_view)
        conn.commit()
        return row
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail=f"Subject '{name}' already exists in Class {grade}")
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/subjects/{subject_id}")
def update_subject(subject_id: int, payload: SubjectUpdate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    data = fields_set(payload)
    sets, values = [], []
    if "name" in data:
        name = " ".join((data["name"] or "").split())[:100]
        if not name:
            raise HTTPException(status_code=400, detail="Subject name is required")
        sets.append("name = %s")
        values.append(name)
    if "default_total_marks" in data:
        tot = data["default_total_marks"]
        if tot is None or tot <= 0 or tot > 10000:
            raise HTTPException(status_code=400, detail="Total marks must be greater than 0")
        sets.append("default_total_marks = %s")
        values.append(tot)
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            f"UPDATE subjects SET {', '.join(sets)} WHERE id = %s RETURNING *;",
            (*values, subject_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Subject not found")
        updated["default_total_marks"] = float(updated["default_total_marks"])
        record_activity_log(cur, updated["school_id"], session, "UPDATE", "Reports & Marks", f"Updated subject '{updated['name']}' (Total: {updated['default_total_marks']}) in Class {updated['grade']}", grade=updated["grade"], target_name=updated["name"], actor_view=x_actor_view)
        conn.commit()
        return updated
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="A subject with this name already exists in this class")
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/subjects/{subject_id}")
def delete_subject(subject_id: int, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("DELETE FROM subjects WHERE id = %s RETURNING *;", (subject_id,))
        deleted = cur.fetchone()
        if not deleted:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Subject not found")
        record_activity_log(cur, deleted["school_id"], session, "DELETE", "Reports & Marks", f"Deleted subject '{deleted['name']}' from Class {deleted['grade']}", grade=deleted["grade"], target_name=deleted["name"], actor_view=x_actor_view)
        conn.commit()
        return {"deleted": True, "id": subject_id}
    finally:
        cur.close()
        conn.close()


# ---------- Student Reports & Marks ----------

@app.get("/api/v1/reports")
def list_class_reports(
    school_id: Optional[int] = None,
    grade: str = "5-A",
    test_id: Optional[int] = None,
    view: str = "management",
    session: Optional[dict] = Depends(get_optional_session),
):
    """
    Returns tests, subjects, and per-student reports for a class.
    Server overrides ?view= using the verified Bearer session role so students/teachers cannot spoof management view.
    """
    school_id = enforce_school_scope(session, school_id)
    view = resolve_effective_view(view, session)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        stu_scope_id, live_grade = get_student_scope(cur, session)
        clean_grade = live_grade if live_grade else grade.strip()

        cur.execute(
            "SELECT * FROM tests WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (sid, clean_grade),
        )
        tests_rows = cur.fetchall()

        selected_test = None
        if test_id is not None:
            selected_test = next((t for t in tests_rows if t["id"] == test_id), None)
        if selected_test is None and tests_rows:
            selected_test = tests_rows[0]

        cur.execute(
            "SELECT * FROM subjects WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (sid, clean_grade),
        )
        subjects_rows = cur.fetchall()
        for s in subjects_rows:
            s["default_total_marks"] = float(s["default_total_marks"])

        if stu_scope_id is not None:
            cur.execute("SELECT * FROM students WHERE id = %s;", (stu_scope_id,))
        else:
            cur.execute(
                "SELECT * FROM students WHERE school_id = %s AND grade = %s ORDER BY roll_no ASC;",
                (sid, clean_grade),
            )
        student_rows = cur.fetchall()

        clean_view = (view or "management").strip().lower()
        if clean_view not in ("management", "teacher", "student"):
            clean_view = "management"
        role_perms = get_school_permissions(cur, sid)
        allow_raw = True if clean_view == "management" else bool(role_perms[clean_view]["features"].get("show_raw_marks", clean_view == "teacher"))

        reports = [
            build_student_report_dict(cur, stu, selected_test, subjects_rows, view=clean_view, show_raw_marks=allow_raw)
            for stu in student_rows
        ]
        return {
            "grade": clean_grade,
            "view": clean_view,
            "show_raw_marks": allow_raw,
            "tests": tests_rows,
            "active_test": selected_test,
            "subjects": subjects_rows,
            "reports": reports,
        }
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/reports/import-template.csv")
def download_marks_import_template(
    school_id: Optional[int] = None,
    grade: str = "5-A",
    test_id: Optional[int] = None,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
):
    """Download a pre-filled class roster & subjects CSV template for bulk exam marks import."""
    scoped_sid = enforce_school_scope(session, school_id)
    clean_grade = clean_text(grade or "5-A", 40) or "5-A"
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        seed_default_tests_and_subjects(cur, sid, clean_grade)

        cur.execute(
            "SELECT * FROM subjects WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (sid, clean_grade),
        )
        subjects = cur.fetchall()
        cur.execute(
            "SELECT * FROM tests WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (sid, clean_grade),
        )
        tests = cur.fetchall()
        selected_test = next((t for t in tests if t["id"] == test_id), None) if test_id is not None else (tests[0] if tests else None)

        cur.execute(
            "SELECT * FROM students WHERE school_id = %s AND grade = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY roll_no ASC;",
            (sid, clean_grade),
        )
        students = cur.fetchall()

        buf = io.StringIO()
        buf.write("\ufeff")
        writer = csv.writer(buf)
        sub_headers = []
        for s in subjects:
            tot = float(s["default_total_marks"])
            tot_lbl = int(tot) if tot.is_integer() else tot
            sub_headers.append(f"{s['name']} ({tot_lbl})")
        writer.writerow(["roll_no", "full_name", *sub_headers, "remark"])

        if students:
            for stu in students:
                marks_map = {}
                remark_val = ""
                if selected_test:
                    cur.execute(
                        "SELECT subject_id, obtained_marks, total_marks FROM student_marks WHERE student_id = %s AND test_id = %s;",
                        (stu["id"], selected_test["id"]),
                    )
                    for m in cur.fetchall():
                        obt = float(m["obtained_marks"])
                        marks_map[m["subject_id"]] = int(obt) if obt.is_integer() else obt
                    cur.execute(
                        "SELECT remark FROM student_test_remarks WHERE student_id = %s AND test_id = %s;",
                        (stu["id"], selected_test["id"]),
                    )
                    rr = cur.fetchone()
                    if rr and rr.get("remark"):
                        remark_val = rr["remark"]
                writer.writerow([
                    stu["roll_no"],
                    stu["full_name"],
                    *[marks_map.get(s["id"], "") for s in subjects],
                    remark_val,
                ])
        else:
            writer.writerow(["01", "Aarav Sharma", *["85" for _ in subjects], "Good progress"])
            writer.writerow(["02", "Ananya Gowda", *["92" for _ in subjects], "Excellent work"])

        buf.seek(0)
        safe_grade = re.sub(r"[^A-Za-z0-9_-]+", "_", clean_grade)
        safe_test = re.sub(r"[^A-Za-z0-9_-]+", "_", selected_test["name"]) if selected_test else "exam"
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f"attachment; filename=marks_template_{safe_grade}_{safe_test}.csv"},
        )
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/reports/bulk-import")
def bulk_import_exam_marks(
    payload: BulkMarksCsvImportPayload,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """Bulk import class exam marks & remarks from CSV for a selected test with per-row SAVEPOINT validation."""
    scoped_sid = enforce_school_scope(session, payload.school_id)
    clean_grade = clean_text(payload.grade or "5-A", 40) or "5-A"
    headers, rows = _parse_bulk_csv(payload.csv_text)

    conn = get_conn()
    cur = conn.cursor()
    students_updated = 0
    marks_saved = 0
    marks_cleared = 0
    skipped = 0
    errors = []

    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        if sid is None:
            raise HTTPException(status_code=400, detail="School not found")

        cur.execute(
            "SELECT * FROM tests WHERE id = %s AND school_id = %s;",
            (payload.test_id, sid),
        )
        test_row = cur.fetchone()
        if not test_row:
            raise HTTPException(status_code=404, detail="Selected exam/test not found for this school")
        target_grade = test_row["grade"] or clean_grade

        cur.execute(
            "SELECT * FROM subjects WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (sid, target_grade),
        )
        subjects = cur.fetchall()
        if not subjects:
            raise HTTPException(status_code=400, detail=f"No subjects configured for Class {target_grade}")

        sub_by_norm = {_normalize_csv_header(s["name"]): s for s in subjects}
        meta_cols = {
            "roll_no", "roll", "roll_number", "rollno",
            "full_name", "student_name", "name",
            "grade", "class", "class_section",
            "remark", "remarks", "teacher_remark", "comment", "comments",
        }
        # Map each CSV column header to (subject_row, default_total_marks)
        col_subject_map = {}
        unmatched_columns = []
        matched_subject_names = []
        seen_sub_ids = set()
        for h in headers:
            if not h or h in meta_cols:
                continue
            matched_sub = sub_by_norm.get(h)
            header_max = None
            if not matched_sub:
                base_h, parsed_max = _strip_subject_header_max(h)
                matched_sub = sub_by_norm.get(base_h)
                header_max = parsed_max
            if matched_sub and matched_sub["id"] not in seen_sub_ids:
                seen_sub_ids.add(matched_sub["id"])
                eff_total = header_max if header_max is not None else float(matched_sub["default_total_marks"])
                col_subject_map[h] = (matched_sub, eff_total)
                matched_subject_names.append(matched_sub["name"])
            elif not matched_sub:
                unmatched_columns.append(h)

        has_remark_col = any(h in ("remark", "remarks", "teacher_remark", "comment", "comments") for h in headers)
        if not col_subject_map and not has_remark_col:
            expected_list = ", ".join(s["name"] for s in subjects)
            raise HTTPException(
                status_code=400,
                detail=f"No CSV columns matched Class {target_grade} subjects ({expected_list}). Download the class template CSV first.",
            )

        cur.execute(
            "SELECT * FROM students WHERE school_id = %s AND grade = %s AND COALESCE(erased, FALSE) = FALSE;",
            (sid, target_grade),
        )
        class_students = cur.fetchall()
        stu_by_roll = {}
        stu_by_roll_stripped = {}
        for s in class_students:
            rn = str(s["roll_no"] or "").strip().lower()
            stu_by_roll[rn] = s
            rn_stripped = rn.lstrip("0") or "0"
            if rn_stripped not in stu_by_roll_stripped:
                stu_by_roll_stripped[rn_stripped] = s

        for row_num, r in rows:
            roll_raw = _pick_csv_val(r, ("roll_no", "roll", "roll_number", "rollno"))
            name_hint = _pick_csv_val(r, ("full_name", "student_name", "name"))
            if not roll_raw:
                skipped += 1
                errors.append({"row": row_num, "identifier": name_hint or f"Row {row_num}", "error": "Missing roll_no"})
                continue

            rn_key = roll_raw.strip().lower()
            stu = stu_by_roll.get(rn_key) or stu_by_roll_stripped.get(rn_key.lstrip("0") or "0")
            if not stu:
                skipped += 1
                errors.append({"row": row_num, "identifier": f"Roll #{roll_raw}" + (f" ({name_hint})" if name_hint else ""), "error": f"Student Roll #{roll_raw} not found in Class {target_grade}"})
                continue

            cur.execute("SAVEPOINT sp_marks_import;")
            try:
                row_saved = 0
                row_cleared = 0
                row_errors = []

                for col_key, (sub_row, col_default_total) in col_subject_map.items():
                    raw_cell = (r.get(col_key) or "").strip()
                    try:
                        parsed = _parse_mark_cell(raw_cell, col_default_total)
                    except ValueError as ve:
                        row_errors.append(f"{sub_row['name']}: {ve}")
                        continue

                    if parsed is None:
                        if payload.clear_blank_marks:
                            cur.execute(
                                "DELETE FROM student_marks WHERE student_id = %s AND test_id = %s AND subject_id = %s;",
                                (stu["id"], test_row["id"], sub_row["id"]),
                            )
                            if cur.rowcount > 0:
                                row_cleared += 1
                        continue

                    obt_val, tot_val = parsed
                    cur.execute(
                        """
                        INSERT INTO student_marks (student_id, test_id, subject_id, obtained_marks, total_marks)
                        VALUES (%s, %s, %s, %s, %s)
                        ON CONFLICT (student_id, test_id, subject_id)
                        DO UPDATE SET obtained_marks = EXCLUDED.obtained_marks, total_marks = EXCLUDED.total_marks;
                        """,
                        (stu["id"], test_row["id"], sub_row["id"], obt_val, tot_val),
                    )
                    row_saved += 1

                if row_errors:
                    cur.execute("ROLLBACK TO SAVEPOINT sp_marks_import;")
                    cur.execute("RELEASE SAVEPOINT sp_marks_import;")
                    skipped += 1
                    errors.append({
                        "row": row_num,
                        "identifier": f"Roll #{stu['roll_no']} ({stu['full_name']})",
                        "error": "; ".join(row_errors),
                    })
                    continue

                remark_updated = False
                if has_remark_col:
                    rem_val = _pick_csv_val(r, ("remark", "remarks", "teacher_remark", "comment", "comments"))[:2000]
                    if rem_val or payload.clear_blank_marks:
                        cur.execute(
                            """
                            INSERT INTO student_test_remarks (student_id, test_id, remark)
                            VALUES (%s, %s, %s)
                            ON CONFLICT (student_id, test_id)
                            DO UPDATE SET remark = EXCLUDED.remark;
                            """,
                            (stu["id"], test_row["id"], rem_val),
                        )
                        cur.execute("UPDATE students SET remarks = %s WHERE id = %s;", (rem_val, stu["id"]))
                        remark_updated = True

                if row_saved > 0 or row_cleared > 0 or remark_updated:
                    students_updated += 1
                    marks_saved += row_saved
                    marks_cleared += row_cleared
                else:
                    skipped += 1

                cur.execute("RELEASE SAVEPOINT sp_marks_import;")
            except Exception as exc:
                cur.execute("ROLLBACK TO SAVEPOINT sp_marks_import;")
                cur.execute("RELEASE SAVEPOINT sp_marks_import;")
                skipped += 1
                errors.append({"row": row_num, "identifier": f"Roll #{stu['roll_no']} ({stu['full_name']})", "error": str(exc)[:180]})

        if students_updated > 0:
            record_activity_log(
                cur, sid, session, "ENTRY", "Reports & Marks",
                f"Bulk CSV marks import for '{test_row['name']}' (Class {target_grade}): {students_updated} student(s), {marks_saved} mark(s) saved",
                grade=target_grade,
                target_name=test_row["name"],
                actor_view=x_actor_view,
            )
        conn.commit()
        return {
            "test_id": test_row["id"],
            "test_name": test_row["name"],
            "grade": target_grade,
            "total_rows": len(rows),
            "students_updated": students_updated,
            "marks_saved": marks_saved,
            "marks_cleared": marks_cleared,
            "skipped": skipped,
            "matched_subjects": matched_subject_names,
            "unmatched_columns": unmatched_columns,
            "error_count": len(errors),
            "errors": errors[:100],
        }
    finally:
        cur.close()
        conn.close()




@app.put("/api/v1/reports/grid")
def upsert_marks_grid_batch(
    payload: MarksGridBatchUpsert,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """
    Excel-style batch marks grid save endpoint.
    Validates every cell against subject IA/SEE & total max marks before committing atomically.
    """
    scoped_sid = enforce_school_scope(session, payload.school_id)
    if not payload.cells:
        return {"saved_count": 0, "cleared_count": 0, "students_updated": 0}

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        cur.execute("SELECT * FROM tests WHERE id = %s AND school_id = %s;", (payload.test_id, sid))
        test_row = cur.fetchone()
        if not test_row:
            raise HTTPException(status_code=404, detail="Selected exam/test not found for this institution.")

        target_grade = test_row["grade"] or clean_text(payload.grade, 60)
        cur.execute(
            "SELECT * FROM subjects WHERE school_id = %s AND grade = %s;",
            (sid, target_grade),
        )
        sub_by_id = {int(s["id"]): dict(s) for s in cur.fetchall()}

        cur.execute(
            "SELECT id, full_name, roll_no FROM students WHERE school_id = %s AND grade = %s;",
            (sid, target_grade),
        )
        stu_by_id = {int(s["id"]): dict(s) for s in cur.fetchall()}

        validation_errors = []
        prepared = []
        for idx, cell in enumerate(payload.cells):
            stu = stu_by_id.get(int(cell.student_id))
            sub = sub_by_id.get(int(cell.subject_id))
            if not stu or not sub:
                continue

            sub_tot = float(cell.total_marks if cell.total_marks and cell.total_marks > 0 else sub["default_total_marks"])
            sub_imax = float(sub.get("internal_max") or 0)
            sub_emax = float(sub.get("external_max") or sub_tot)

            imarks = cell.internal_marks
            emarks = cell.external_marks
            obt = cell.obtained_marks

            if imarks is not None:
                if imarks < 0:
                    validation_errors.append(f"{stu['full_name']} ({sub['name']}): IA marks cannot be negative.")
                    continue
                if sub_imax > 0 and imarks > sub_imax:
                    validation_errors.append(f"{stu['full_name']} ({sub['name']}): IA marks ({imarks:g}) exceed max {sub_imax:g}.")
                    continue
            if emarks is not None:
                if emarks < 0:
                    validation_errors.append(f"{stu['full_name']} ({sub['name']}): SEE/External marks cannot be negative.")
                    continue
                if sub_emax > 0 and emarks > sub_emax:
                    validation_errors.append(f"{stu['full_name']} ({sub['name']}): SEE marks ({emarks:g}) exceed max {sub_emax:g}.")
                    continue

            if imarks is not None or emarks is not None:
                obt = round(float(imarks or 0) + float(emarks or 0), 2)

            if obt is None:
                prepared.append(("DELETE", stu["id"], sub["id"], None, sub_tot, None, None))
                continue

            if obt < 0 or obt > sub_tot:
                validation_errors.append(f"{stu['full_name']} ({sub['name']}): Obtained ({obt:g}) must be between 0 and {sub_tot:g}.")
                continue

            prepared.append(("UPSERT", stu["id"], sub["id"], round(float(obt), 2), round(sub_tot, 2), imarks, emarks))

        if validation_errors:
            raise HTTPException(
                status_code=400,
                detail="Invalid marks in grid: " + " | ".join(validation_errors[:5]) + (f" (+{len(validation_errors) - 5} more)" if len(validation_errors) > 5 else ""),
            )

        saved_cnt = 0
        cleared_cnt = 0
        touched_students = set()
        for op, stu_id, sub_id, obt_v, tot_v, im_v, em_v in prepared:
            touched_students.add(stu_id)
            if op == "DELETE":
                cur.execute(
                    "DELETE FROM student_marks WHERE student_id = %s AND test_id = %s AND subject_id = %s;",
                    (stu_id, payload.test_id, sub_id),
                )
                if cur.rowcount > 0:
                    cleared_cnt += 1
            else:
                cur.execute(
                    """
                    INSERT INTO student_marks (student_id, test_id, subject_id, obtained_marks, total_marks, internal_marks, external_marks)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (student_id, test_id, subject_id)
                    DO UPDATE SET
                        obtained_marks = EXCLUDED.obtained_marks,
                        total_marks = EXCLUDED.total_marks,
                        internal_marks = EXCLUDED.internal_marks,
                        external_marks = EXCLUDED.external_marks;
                    """,
                    (stu_id, payload.test_id, sub_id, obt_v, tot_v, im_v, em_v),
                )
                saved_cnt += 1

        record_activity_log(
            cur, sid, session, "ENTRY", "Reports & Marks",
            f"Saved Excel marks grid for '{test_row['name']}' ({target_grade}): {saved_cnt} mark(s) updated, {cleared_cnt} cleared across {len(touched_students)} student(s)",
            grade=target_grade, target_name=test_row["name"], actor_view=x_actor_view,
        )
        conn.commit()
        return {
            "saved": True,
            "test_id": payload.test_id,
            "grade": target_grade,
            "saved_count": saved_cnt,
            "cleared_count": cleared_cnt,
            "students_updated": len(touched_students),
        }
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/students/{student_id}/report")
def get_student_report(
    student_id: int,
    test_id: Optional[int] = None,
    view: str = "management",
    session: Optional[dict] = Depends(get_optional_session),
):
    view = resolve_effective_view(view, session)
    conn = get_conn()
    cur = conn.cursor()
    try:
        stu_scope_id, _ = get_student_scope(cur, session)
        if stu_scope_id is not None and int(student_id) != stu_scope_id:
            raise HTTPException(status_code=403, detail="Students can only view their own report.")
        cur.execute("SELECT * FROM students WHERE id = %s;", (student_id,))
        stu = cur.fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found")

        cur.execute(
            "SELECT * FROM tests WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (stu["school_id"], stu["grade"]),
        )
        tests_rows = cur.fetchall()
        selected_test = next((t for t in tests_rows if t["id"] == test_id), None) if test_id is not None else (tests_rows[0] if tests_rows else None)

        cur.execute(
            "SELECT * FROM subjects WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (stu["school_id"], stu["grade"]),
        )
        subjects_rows = cur.fetchall()
        for s in subjects_rows:
            s["default_total_marks"] = float(s["default_total_marks"])

        clean_view = (view or "management").strip().lower()
        if clean_view not in ("management", "teacher", "student"):
            clean_view = "management"
        role_perms = get_school_permissions(cur, stu["school_id"])
        allow_raw = True if clean_view == "management" else bool(role_perms[clean_view]["features"].get("show_raw_marks", clean_view == "teacher"))
        return build_student_report_dict(cur, stu, selected_test, subjects_rows, view=clean_view, show_raw_marks=allow_raw)
    finally:
        cur.close()
        conn.close()


@app.put("/api/v1/students/{student_id}/report")
def upsert_student_report(student_id: int, payload: StudentReportUpsert, _session: dict = Depends(require_roles("admin", "management", "teacher")), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    """Management endpoint to enter/edit obtained & total marks per subject and individual student remarks."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM students WHERE id = %s;", (student_id,))
        stu = cur.fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found")

        cur.execute("SELECT * FROM tests WHERE id = %s;", (payload.test_id,))
        test_row = cur.fetchone()
        if not test_row:
            raise HTTPException(status_code=404, detail="Test not found")

        for item in payload.marks:
            eff_obt = item.obtained_marks
            if eff_obt is None and (item.internal_marks is not None or item.external_marks is not None):
                eff_obt = round(float(item.internal_marks or 0) + float(item.external_marks or 0), 2)
            if eff_obt is None:
                cur.execute(
                    "DELETE FROM student_marks WHERE student_id = %s AND test_id = %s AND subject_id = %s;",
                    (student_id, payload.test_id, item.subject_id),
                )
                continue
            if item.total_marks <= 0:
                raise HTTPException(status_code=400, detail="Total marks must be greater than 0")
            if eff_obt < 0 or eff_obt > item.total_marks:
                raise HTTPException(
                    status_code=400,
                    detail=f"Obtained marks ({eff_obt}) must be between 0 and total marks ({item.total_marks})",
                )
            cur.execute(
                """
                INSERT INTO student_marks (student_id, test_id, subject_id, obtained_marks, total_marks, internal_marks, external_marks)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (student_id, test_id, subject_id)
                DO UPDATE SET
                    obtained_marks = EXCLUDED.obtained_marks,
                    total_marks = EXCLUDED.total_marks,
                    internal_marks = EXCLUDED.internal_marks,
                    external_marks = EXCLUDED.external_marks;
                """,
                (student_id, payload.test_id, item.subject_id, eff_obt, item.total_marks, item.internal_marks, item.external_marks),
            )

        if payload.remark is not None:
            clean_remark = payload.remark.strip()[:2000]
            cur.execute(
                """
                INSERT INTO student_test_remarks (student_id, test_id, remark)
                VALUES (%s, %s, %s)
                ON CONFLICT (student_id, test_id)
                DO UPDATE SET remark = EXCLUDED.remark;
                """,
                (student_id, payload.test_id, clean_remark),
            )
            cur.execute(
                "UPDATE students SET remarks = %s WHERE id = %s;",
                (clean_remark, student_id),
            )
            stu["remarks"] = clean_remark

        cur.execute(
            "SELECT * FROM subjects WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (stu["school_id"], stu["grade"]),
        )
        subjects_rows = cur.fetchall()
        for s in subjects_rows:
            s["default_total_marks"] = float(s["default_total_marks"])

        entered_n = sum(1 for m in payload.marks if m.obtained_marks is not None)
        rem_note = " & remarks" if payload.remark is not None else ""
        record_activity_log(
            cur, stu["school_id"], _session, "ENTRY", "Reports & Marks",
            f"Saved marks ({entered_n} subject(s)){rem_note} for {stu['full_name']} (Roll #{stu['roll_no']}, Class {stu['grade']}) in '{test_row['name']}'",
            grade=stu["grade"], target_name=stu["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return build_student_report_dict(cur, stu, test_row, subjects_rows, view="management")
    except psycopg2.errors.ForeignKeyViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="Invalid subject or test reference")
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/students/{student_id}/report")
def clear_student_report(student_id: int, test_id: int, _session: dict = Depends(require_roles("admin", "management", "teacher")), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id, full_name, roll_no, grade FROM students WHERE id = %s;", (student_id,))
        stu_info = cur.fetchone()
        cur.execute("SELECT name FROM tests WHERE id = %s;", (test_id,))
        t_info = cur.fetchone()
        cur.execute(
            "DELETE FROM student_marks WHERE student_id = %s AND test_id = %s;",
            (student_id, test_id),
        )
        cur.execute(
            "DELETE FROM student_test_remarks WHERE student_id = %s AND test_id = %s;",
            (student_id, test_id),
        )
        if stu_info:
            t_name = t_info["name"] if t_info else f"Test #{test_id}"
            record_activity_log(
                cur, stu_info["school_id"], _session, "DELETE", "Reports & Marks",
                f"Cleared marks and remarks for {stu_info['full_name']} (Roll #{stu_info['roll_no']}, Class {stu_info['grade']}) in '{t_name}'",
                grade=stu_info["grade"], target_name=stu_info["full_name"], actor_view=x_actor_view,
            )
        conn.commit()
        return {"cleared": True, "student_id": student_id, "test_id": test_id}
    finally:
        cur.close()
        conn.close()


# ---------- Students ----------

@app.get("/api/v1/students")
def list_students(
    school_id: Optional[int] = None,
    grade: Optional[str] = None,
    view: str = "management",
    session: Optional[dict] = Depends(get_optional_session),
):
    school_id = enforce_school_scope(session, school_id)
    view = resolve_effective_view(view, session)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        stu_scope_id, _ = get_student_scope(cur, session)
        if stu_scope_id is not None:
            cur.execute("SELECT * FROM students WHERE id = %s;", (stu_scope_id,))
        elif grade and grade.strip():
            cur.execute(
                "SELECT * FROM students WHERE school_id = %s AND grade = %s ORDER BY roll_no ASC;",
                (sid, grade.strip()),
            )
        else:
            cur.execute(
                "SELECT * FROM students WHERE school_id = %s ORDER BY grade ASC, roll_no ASC;",
                (sid,),
            )
        clean_view = (view or "management").strip().lower()
        allow_stu_photo = (clean_view == "student")
        rows = [sanitize_student_row(r, allow_photo=allow_stu_photo) for r in cur.fetchall()]
        if clean_view in ("teacher", "student"):
            role_perms = get_school_permissions(cur, sid)
            return [redact_student_for_view(r, clean_view, role_perms) for r in rows]
        return rows
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/students/import-template.csv")
def download_students_import_template(school_id: Optional[int] = None):
    """Download ready-to-fill institution-tailored CSV template for student import (only full_name is required)."""
    ed_level = "K10_SCHOOL"
    sample_grade = "5-A"
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        if sid is not None:
            ed_level = _get_school_education_level(cur, sid)
            cur.execute("SELECT label FROM classes WHERE school_id = %s ORDER BY grade_num ASC, section ASC LIMIT 1;", (sid,))
            r = cur.fetchone()
            if r and r.get("label"):
                sample_grade = r["label"]
    finally:
        cur.close()
        conn.close()

    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)
    if ed_level == "PU_COLLEGE":
        writer.writerow([
            "full_name", "student_phone", "email", "roll_no", "grade", "second_language", "exam_prep_track",
            "dob", "father_name", "father_phone", "mother_name", "mother_phone",
            "parent_email", "city", "pincode",
        ])
        writer.writerow([
            "Aarav Sharma", "9845099101", "aarav.sharma@example.com", "", sample_grade, "Kannada", "KCET / NEET",
            "15082009", "Rajesh Sharma", "9845011201", "Priya Sharma", "9845011202",
            "rajesh.sharma@example.com", "Bengaluru", "560046",
        ])
        writer.writerow([
            "Ananya Gowda", "9845099102", "ananya.gowda@example.com", "", sample_grade, "Hindi", "JEE / Board Focus",
            "22112009", "Mahesh Gowda", "9845011203", "Lakshmi Gowda", "9845011204",
            "mahesh.gowda@example.com", "Bengaluru", "560038",
        ])
    elif ed_level == "DEGREE_COLLEGE":
        writer.writerow([
            "full_name", "student_phone", "email", "roll_no", "grade", "open_elective", "skill_course", "mentor_name",
            "dob", "father_name", "father_phone", "parent_email", "city", "pincode",
        ])
        writer.writerow([
            "Aarav Sharma", "9845099101", "aarav.sharma@example.com", "", sample_grade, "Data Literacy", "Python Lab", "Prof. Meenakshi Rao",
            "15082006", "Rajesh Sharma", "9845011201", "rajesh.sharma@example.com", "Bengaluru", "560046",
        ])
        writer.writerow([
            "Ananya Gowda", "9845099102", "ananya.gowda@example.com", "", sample_grade, "Financial Markets", "Digital Fluency", "Prof. Suresh Babu",
            "22112006", "Mahesh Gowda", "9845011203", "mahesh.gowda@example.com", "Bengaluru", "560038",
        ])
    else:
        writer.writerow([
            "full_name", "roll_no", "grade", "admission_date", "dob",
            "father_name", "father_phone", "father_occupation",
            "mother_name", "mother_phone", "mother_occupation",
            "guardian_name", "guardian_relation", "guardian_phone",
            "email", "parent_email",
            "address_line1", "address_line2", "city", "state", "pincode",
            "commute_mode", "commute_details",
        ])
        writer.writerow([
            "Aarav Sharma", "", sample_grade, "2026-06-01", "15082016",
            "Rajesh Sharma", "9845011201", "Engineer",
            "Priya Sharma", "9845011202", "Teacher",
            "", "", "",
            "", "rajesh.sharma@example.com",
            "12 MG Road", "Benson Town", "Bengaluru", "Karnataka", "560046",
            "School Bus", "Route 2 - Benson Town Stop",
        ])
        writer.writerow([
            "Ananya Gowda", "", sample_grade, "2026-06-01", "22112015",
            "Mahesh Gowda", "9845011203", "Business",
            "Lakshmi Gowda", "9845011204", "Homemaker",
            "", "", "",
            "", "mahesh.gowda@example.com",
            "44 Indiranagar 2nd Stage", "", "Bengaluru", "Karnataka", "560038",
            "Walk", "Parent Pickup",
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=shikshalite_students_import_template.csv"},
    )


@app.post("/api/v1/students/bulk-import/preview")
def preview_bulk_import_students(
    payload: BulkCsvImportPayload,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
):
    """Parse Word (.docx), PDF (.pdf), Excel (.xlsx/.xls), or CSV and return a live preview before importing."""
    enforce_school_scope(session, payload.school_id)
    source_format, headers, rows = _extract_student_rows_from_input(
        csv_text=payload.csv_text,
        file_name=payload.file_name,
        file_base64=payload.file_base64,
    )
    preview_rows = []
    valid_count = 0
    for row_num, r in rows:
        full_name = clean_text(_pick_csv_val(r, ("full_name", "student_name", "name", "candidate_name", "pupil_name", "learner_name", "student", "name_of_student", "name_of_the_student", "student_full_name")), 120)
        if len(full_name) >= 2:
            valid_count += 1
        if len(preview_rows) < 8:
            preview_rows.append({
                "row": row_num,
                "full_name": full_name,
                "roll_no": _pick_csv_val(r, ("roll_no", "roll", "roll_number", "rollno", "reg_no", "register_no", "register_number", "registration_no", "usn", "admission_no"))[:10] or "(Auto)",
                "grade": clean_text(_pick_csv_val(r, ("grade", "class", "class_section", "section_label", "batch", "pu_class", "puc_class", "program", "semester", "course_batch", "class_batch")) or (payload.default_grade or ""), 60),
                "phone": _pick_csv_val(r, ("student_phone", "student_mobile", "student_mobile_no", "student_mobile_number", "student_contact", "mobile_no", "mobile_number", "father_phone", "mother_phone", "guardian_phone", "parent_phone", "phone", "mobile", "contact", "contact_no")),
                "email": _pick_csv_val(r, ("email", "email_address", "student_email", "student_email_address", "login_email", "parent_email")),
            })
    return {
        "source_format": source_format,
        "headers": headers,
        "total_rows": len(rows),
        "valid_rows": valid_count,
        "preview": preview_rows,
    }


@app.post("/api/v1/students/bulk-import")
def bulk_import_students(
    payload: BulkCsvImportPayload,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """
    Universal student import supporting Word (.docx), PDF (.pdf), Excel (.xlsx/.xls), and CSV files.
    ONLY the student's Full Name is required; roll numbers are auto-assigned sequentially when omitted.
    Automatically applies institution-appropriate defaults for Schools, PU Colleges, and Degree Colleges.
    """
    scoped_sid = enforce_school_scope(session, payload.school_id)
    source_format, _, rows = _extract_student_rows_from_input(
        csv_text=payload.csv_text,
        file_name=payload.file_name,
        file_base64=payload.file_base64,
    )

    conn = get_conn()
    cur = conn.cursor()
    created_cnt = 0
    updated_cnt = 0
    skipped_cnt = 0
    errors = []
    affected_grades = set()

    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        if sid is None:
            raise HTTPException(status_code=400, detail="School not found")
        cur.execute("SELECT * FROM schools WHERE id = %s;", (sid,))
        sc_row = cur.fetchone()
        if not sc_row:
            raise HTTPException(status_code=404, detail="School not found")
        sc_dict = dict(sc_row)
        ed_level = infer_education_level(
            sc_dict.get("name") or "",
            sc_dict.get("short_name") or "",
            explicit_level=sc_dict.get("education_level"),
            feature_access=sc_dict.get("feature_access"),
            allow_explicit_k10=True,
        )

        cur.execute("SELECT * FROM classes WHERE school_id = %s ORDER BY grade_num ASC, section ASC;", (sid,))
        school_classes = [dict(c) for c in cur.fetchall()]
        class_by_label = {c["label"].strip().lower(): c for c in school_classes}
        first_class_label = school_classes[0]["label"] if school_classes else ("1st PUC PCMB-A" if ed_level == "PU_COLLEGE" else ("B.Sc PMCs S1-A" if ed_level == "DEGREE_COLLEGE" else "5-A"))
        fallback_grade = clean_text(payload.default_grade or first_class_label, 60) or first_class_label

        cur.execute("SELECT grade, roll_no FROM students WHERE school_id = %s;", (sid,))
        rolls_by_grade: dict[str, set[str]] = {}
        for sr in cur.fetchall():
            g_k = str(sr.get("grade") or "")
            rolls_by_grade.setdefault(g_k, set()).add(str(sr.get("roll_no") or "").strip().lower())
        grade_counters: dict[str, int] = {}

        for row_num, r in rows:
            full_name = clean_text(
                _pick_csv_val(r, (
                    "full_name", "student_name", "name", "candidate_name", "pupil_name",
                    "learner_name", "student", "name_of_student", "name_of_the_student", "student_full_name",
                )),
                120,
            )
            explicit_roll = _pick_csv_val(r, (
                "roll_no", "roll", "roll_number", "rollno", "reg_no", "register_no",
                "register_number", "registration_no", "usn", "admission_no",
            ))[:10]
            raw_grade = clean_text(
                _pick_csv_val(r, (
                    "grade", "class", "class_section", "section_label", "batch",
                    "pu_class", "puc_class", "program", "semester", "course_batch", "class_batch",
                )) or fallback_grade,
                60,
            ) or fallback_grade

            matched_cls = class_by_label.get(raw_grade.lower())
            grade = matched_cls["label"] if matched_cls else raw_grade

            if len(full_name) < 2:
                errors.append({"row": row_num, "identifier": explicit_roll or f"Row {row_num}", "error": "Missing required Student Full Name (min 2 chars)"})
                continue

            cur.execute("SAVEPOINT sp_stu_import;")
            try:
                dob_raw = _pick_csv_val(r, ("dob", "date_of_birth", "dob_ddmmyyyy", "birth_date"))
                dob = ""
                if dob_raw:
                    try:
                        dob = _parse_csv_dob(dob_raw)
                    except HTTPException:
                        dob = ""

                pin_raw = _pick_csv_val(r, ("pincode", "pin", "pin_code", "postal_code"))
                pincode = ""
                if pin_raw:
                    try:
                        pincode = validate_pincode(pin_raw)
                    except HTTPException:
                        pincode = ""

                admission_date = clean_text(_pick_csv_val(r, ("admission_date", "joining_date", "admitted_on")), 20)
                address_line1 = clean_text(_pick_csv_val(r, ("address_line1", "address_1", "address")), 200)
                address_line2 = clean_text(_pick_csv_val(r, ("address_line2", "address_2")), 200)
                city = clean_text(_pick_csv_val(r, ("city", "town")), 80)
                state_name = clean_text(_pick_csv_val(r, ("state",)), 80)
                father_name = clean_text(_pick_csv_val(r, ("father_name", "father")), 120)
                father_phone = clean_phone(_pick_csv_val(r, ("father_phone", "father_mobile"))[:15])
                father_occupation = clean_text(_pick_csv_val(r, ("father_occupation",)), 100)
                mother_name = clean_text(_pick_csv_val(r, ("mother_name", "mother")), 120)
                mother_phone = clean_phone(_pick_csv_val(r, ("mother_phone", "mother_mobile"))[:15])
                mother_occupation = clean_text(_pick_csv_val(r, ("mother_occupation",)), 100)
                guardian_name = clean_text(_pick_csv_val(r, ("guardian_name", "guardian")), 120)
                guardian_relation = clean_text(_pick_csv_val(r, ("guardian_relation", "relation")), 60)
                guardian_phone = clean_phone(_pick_csv_val(r, ("guardian_phone", "guardian_mobile"))[:15])
                stu_phone = clean_phone(_pick_csv_val(r, ("student_phone", "student_mobile", "student_mobile_no", "student_mobile_number", "student_contact", "mobile_no", "mobile_number"))[:15])
                generic_phone = clean_phone(_pick_csv_val(r, ("phone", "mobile", "contact", "contact_no", "phone_number"))[:15])
                if not stu_phone and ed_level in ("PU_COLLEGE", "DEGREE_COLLEGE") and generic_phone:
                    stu_phone = generic_phone
                stu_email = clean_text(_pick_csv_val(r, ("email", "email_address", "student_email", "student_email_address", "login_email")), 160).lower()
                parent_email = clean_text(_pick_csv_val(r, ("parent_email", "guardian_email")), 160).lower()
                commute_mode = clean_text(_pick_csv_val(r, ("commute_mode", "transport", "transport_mode")), 60)
                commute_details = clean_text(_pick_csv_val(r, ("commute_details", "route", "bus_route")), 240)
                raw_parent_phone = clean_phone(_pick_csv_val(r, ("parent_phone",))[:15]) or ("" if ed_level in ("PU_COLLEGE", "DEGREE_COLLEGE") else generic_phone)
                primary_phone = raw_parent_phone or father_phone or mother_phone or guardian_phone or ""
                primary_parent = clean_text(_pick_csv_val(r, ("parent_name",)), 120) or father_name or mother_name or guardian_name or None

                if ed_level in ("K10_SCHOOL", "COMPOSITE"):
                    _ensure_class_for_grade_label(cur, sid, grade)

                existing = None
                if explicit_roll:
                    cur.execute(
                        "SELECT id, roll_no FROM students WHERE school_id = %s AND grade = %s AND LOWER(roll_no) = LOWER(%s) LIMIT 1;",
                        (sid, grade, explicit_roll),
                    )
                    existing = cur.fetchone()
                elif payload.update_existing:
                    cur.execute(
                        "SELECT id, roll_no FROM students WHERE school_id = %s AND grade = %s AND LOWER(full_name) = LOWER(%s) LIMIT 1;",
                        (sid, grade, full_name),
                    )
                    existing = cur.fetchone()

                if existing:
                    if not payload.update_existing:
                        skipped_cnt += 1
                        errors.append({"row": row_num, "identifier": f"{grade} #{explicit_roll} ({full_name})", "error": "Duplicate roll number in class/batch (skipped)"})
                        cur.execute("RELEASE SAVEPOINT sp_stu_import;")
                        continue
                    cur.execute(
                        """
                        UPDATE students SET
                            full_name = %s,
                            student_phone = COALESCE(NULLIF(%s, ''), student_phone),
                            parent_phone = COALESCE(NULLIF(%s, ''), parent_phone),
                            parent_name = COALESCE(%s, parent_name),
                            email = COALESCE(NULLIF(%s, ''), email),
                            parent_email = COALESCE(NULLIF(%s, ''), parent_email),
                            admission_date = COALESCE(NULLIF(%s, ''), admission_date),
                            dob = COALESCE(NULLIF(%s, ''), dob),
                            address_line1 = COALESCE(NULLIF(%s, ''), address_line1),
                            address_line2 = COALESCE(NULLIF(%s, ''), address_line2),
                            city = COALESCE(NULLIF(%s, ''), city),
                            state = COALESCE(NULLIF(%s, ''), state),
                            pincode = COALESCE(NULLIF(%s, ''), pincode),
                            father_name = COALESCE(NULLIF(%s, ''), father_name),
                            father_phone = COALESCE(NULLIF(%s, ''), father_phone),
                            father_occupation = COALESCE(NULLIF(%s, ''), father_occupation),
                            mother_name = COALESCE(NULLIF(%s, ''), mother_name),
                            mother_phone = COALESCE(NULLIF(%s, ''), mother_phone),
                            mother_occupation = COALESCE(NULLIF(%s, ''), mother_occupation),
                            guardian_name = COALESCE(NULLIF(%s, ''), guardian_name),
                            guardian_relation = COALESCE(NULLIF(%s, ''), guardian_relation),
                            guardian_phone = COALESCE(NULLIF(%s, ''), guardian_phone),
                            commute_mode = COALESCE(NULLIF(%s, ''), commute_mode),
                            commute_details = COALESCE(NULLIF(%s, ''), commute_details)
                        WHERE id = %s
                        RETURNING *;
                        """,
                        (
                            full_name, stu_phone, primary_phone, primary_parent,
                            stu_email, parent_email,
                            admission_date, dob, address_line1, address_line2, city, state_name, pincode,
                            father_name, father_phone, father_occupation,
                            mother_name, mother_phone, mother_occupation,
                            guardian_name, guardian_relation, guardian_phone,
                            commute_mode, commute_details,
                            existing["id"],
                        ),
                    )
                    stu_row = dict(cur.fetchone())
                    sync_student_auth_user(cur, stu_row, sc_dict)
                    updated_cnt += 1
                else:
                    grade_set = rolls_by_grade.setdefault(grade, set())
                    roll_no = explicit_roll if explicit_roll else _next_auto_roll_no(grade_set, grade_counters, grade)
                    grade_set.add(roll_no.lower())

                    cur.execute(
                        """
                        INSERT INTO students (
                            school_id, roll_no, full_name, grade, student_phone, parent_phone, parent_name, status,
                            email, parent_email,
                            admission_date, dob, address_line1, address_line2, city, state, pincode,
                            father_name, father_phone, father_occupation,
                            mother_name, mother_phone, mother_occupation,
                            guardian_name, guardian_relation, guardian_phone,
                            commute_mode, commute_details
                        )
                        VALUES (
                            %s, %s, %s, %s, %s, %s, %s, 'PRESENT',
                            %s, %s,
                            %s, %s, %s, %s, %s, %s, %s,
                            %s, %s, %s,
                            %s, %s, %s,
                            %s, %s, %s,
                            %s, %s
                        )
                        RETURNING *;
                        """,
                        (
                            sid, roll_no, full_name, grade, stu_phone, primary_phone, primary_parent,
                            stu_email, parent_email,
                            admission_date, dob, address_line1, address_line2, city, state_name, pincode,
                            father_name, father_phone, father_occupation,
                            mother_name, mother_phone, mother_occupation,
                            guardian_name, guardian_relation, guardian_phone,
                            commute_mode, commute_details,
                        ),
                    )
                    stu_row = dict(cur.fetchone())
                    sync_student_auth_user(cur, stu_row, sc_dict)
                    created_cnt += 1

                cohort_info = class_by_label.get(grade.lower())
                cohort_prog = str((cohort_info.get("program_level") if cohort_info else "") or "").upper()
                is_col_row = ed_level in ("PU_COLLEGE", "DEGREE_COLLEGE") or cohort_prog in ("PU", "DEGREE")
                if is_col_row:
                    prog_lvl = cohort_prog if cohort_prog in ("PU", "DEGREE") else ("DEGREE" if ed_level == "DEGREE_COLLEGE" else "PU")
                    c_stream = clean_text(_pick_csv_val(r, ("stream",)) or (cohort_info.get("stream") if cohort_info else ""), 60)
                    c_comb = clean_text(_pick_csv_val(r, ("combination",)) or (cohort_info.get("combination") if cohort_info else ""), 80)
                    c_sem = int((cohort_info.get("semester_no") if cohort_info else 0) or 0)
                    c_lang2 = clean_text(_pick_csv_val(r, ("second_language", "lang2")), 60)
                    c_elec = clean_text(_pick_csv_val(r, ("open_elective", "elective")), 120)
                    c_skill = clean_text(_pick_csv_val(r, ("skill_course",)), 120)
                    c_mentor = clean_text(_pick_csv_val(r, ("mentor_name", "mentor")), 120)
                    c_prep = clean_text(_pick_csv_val(r, ("exam_prep_track", "prep_track")), 80)
                    c_proj = clean_text(_pick_csv_val(r, ("project_title",)), 200)
                    c_intern = clean_text(_pick_csv_val(r, ("internship_org",)), 160)
                    c_place = clean_text(_pick_csv_val(r, ("placement_status",)), 40).upper()
                    if c_place not in ("NOT_APPLICABLE", "PREPARING", "SHORTLISTED", "PLACED", "HIGHER_STUDIES", "ENTREPRENEURSHIP"):
                        c_place = "NOT_APPLICABLE"
                    cur.execute(
                        """
                        INSERT INTO college_academic_records (
                            school_id, student_id, grade, program_level, stream, combination, semester_no,
                            second_language, open_elective, skill_course, mentor_name, project_title,
                            internship_org, exam_prep_track, placement_status, hall_ticket_status, updated_at
                        )
                        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'AUTO',CURRENT_TIMESTAMP)
                        ON CONFLICT (student_id, grade)
                        DO UPDATE SET
                            program_level = EXCLUDED.program_level,
                            stream = COALESCE(NULLIF(EXCLUDED.stream, ''), college_academic_records.stream),
                            combination = COALESCE(NULLIF(EXCLUDED.combination, ''), college_academic_records.combination),
                            second_language = COALESCE(NULLIF(EXCLUDED.second_language, ''), college_academic_records.second_language),
                            open_elective = COALESCE(NULLIF(EXCLUDED.open_elective, ''), college_academic_records.open_elective),
                            skill_course = COALESCE(NULLIF(EXCLUDED.skill_course, ''), college_academic_records.skill_course),
                            mentor_name = COALESCE(NULLIF(EXCLUDED.mentor_name, ''), college_academic_records.mentor_name),
                            project_title = COALESCE(NULLIF(EXCLUDED.project_title, ''), college_academic_records.project_title),
                            internship_org = COALESCE(NULLIF(EXCLUDED.internship_org, ''), college_academic_records.internship_org),
                            exam_prep_track = COALESCE(NULLIF(EXCLUDED.exam_prep_track, ''), college_academic_records.exam_prep_track),
                            updated_at = CURRENT_TIMESTAMP;
                        """,
                        (
                            sid, stu_row["id"], grade, prog_lvl, c_stream, c_comb, c_sem,
                            c_lang2, c_elec, c_skill, c_mentor, c_proj, c_intern, c_prep, c_place,
                        ),
                    )

                affected_grades.add(grade)
                cur.execute("RELEASE SAVEPOINT sp_stu_import;")
            except HTTPException as hex_err:
                cur.execute("ROLLBACK TO SAVEPOINT sp_stu_import;")
                cur.execute("RELEASE SAVEPOINT sp_stu_import;")
                errors.append({"row": row_num, "identifier": f"{grade} ({full_name})", "error": str(hex_err.detail)})
            except Exception as exc:
                cur.execute("ROLLBACK TO SAVEPOINT sp_stu_import;")
                cur.execute("RELEASE SAVEPOINT sp_stu_import;")
                errors.append({"row": row_num, "identifier": f"{grade} ({full_name})", "error": str(exc)[:180]})

        for g in sorted(affected_grades):
            ensure_and_sync_whatsapp_group(cur, sid, g)
        if affected_grades:
            ensure_and_sync_whatsapp_group(cur, sid, "ALL")
            record_activity_log(
                cur, sid, session, "ADD", "Student Details",
                f"Bulk student import ({source_format}): {created_cnt} added, {updated_cnt} updated, {skipped_cnt} skipped across {', '.join(sorted(affected_grades))}",
                grade=", ".join(sorted(affected_grades))[:40],
                target_name=f"{created_cnt + updated_cnt} Student(s)",
                actor_view=x_actor_view,
            )
        conn.commit()
        return {
            "source_format": source_format,
            "education_level": ed_level,
            "total_rows": len(rows),
            "created": created_cnt,
            "updated": updated_cnt,
            "skipped": skipped_cnt,
            "error_count": len(errors),
            "errors": errors[:100],
            "affected_grades": sorted(affected_grades),
        }
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/students/{student_id}")
def get_student(student_id: int, session: Optional[dict] = Depends(get_optional_session)):
    conn = get_conn()
    cur = conn.cursor()
    try:
        stu_scope_id, _ = get_student_scope(cur, session)
        if stu_scope_id is not None and int(student_id) != stu_scope_id:
            raise HTTPException(status_code=403, detail="Students can only view their own profile.")
        cur.execute("SELECT * FROM students WHERE id = %s;", (student_id,))
        student = cur.fetchone()
        if not student:
            raise HTTPException(status_code=404, detail="Student not found")
        allow_stu_photo = bool(session and session.get("role") == "student")
        return sanitize_student_row(student, allow_photo=allow_stu_photo)
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/students/{student_id}/alert-contacts")
def get_student_alert_contacts(student_id: int, session: Optional[dict] = Depends(get_optional_session)):
    """Return mapped WhatsApp alert recipients (both parents or guardian) from Student Details."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        stu_scope_id, _ = get_student_scope(cur, session)
        if stu_scope_id is not None and int(student_id) != stu_scope_id:
            raise HTTPException(status_code=403, detail="Students can only view their own contact records.")
        cur.execute("SELECT * FROM students WHERE id = %s;", (student_id,))
        student = cur.fetchone()
        if not student:
            raise HTTPException(status_code=404, detail="Student not found")
        return {
            "student_id": student["id"],
            "full_name": student["full_name"],
            "grade": student["grade"],
            **build_alert_contacts(dict(student)),
        }
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/students")
def add_student(payload: StudentCreate, session: dict = Depends(require_roles("admin", "management", "teacher")), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    payload.school_id = enforce_school_scope(session, payload.school_id)
    roll_no = payload.roll_no.strip()
    full_name = clean_text(payload.full_name, 120)
    grade = clean_text(payload.grade or "5-A", 40) or "5-A"

    if not roll_no or len(roll_no) > 10:
        raise HTTPException(status_code=400, detail="Roll number must be 1 to 10 characters")
    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Student name is required")

    dob = validate_dob_ddmmyyyy(payload.dob)
    pincode = validate_pincode(payload.pincode)
    admission_date = clean_text(payload.admission_date, 20)
    address_line1 = clean_text(payload.address_line1, 200)
    address_line2 = clean_text(payload.address_line2, 200)
    city = clean_text(payload.city, 80)
    state_name = clean_text(payload.state, 80)
    father_name = clean_text(payload.father_name, 120)
    father_phone = clean_phone(payload.father_phone)
    father_occupation = clean_text(payload.father_occupation, 100)
    mother_name = clean_text(payload.mother_name, 120)
    mother_phone = clean_phone(payload.mother_phone)
    mother_occupation = clean_text(payload.mother_occupation, 100)
    guardian_name = clean_text(payload.guardian_name, 120)
    guardian_relation = clean_text(payload.guardian_relation, 60)
    guardian_phone = clean_phone(payload.guardian_phone)
    student_phone = clean_phone(payload.student_phone)
    stu_email = clean_text(payload.email, 160).lower()
    parent_email = clean_text(payload.parent_email, 160).lower()
    commute_mode = clean_text(payload.commute_mode, 60)
    commute_details = clean_text(payload.commute_details, 240)

    primary_phone = clean_phone(payload.parent_phone) or father_phone or mother_phone or guardian_phone or ""
    primary_parent = clean_text(payload.parent_name, 120) or father_name or mother_name or guardian_name or None

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = payload.school_id if payload.school_id is not None else default_school_id(cur)
        cur.execute(
            """
            INSERT INTO students (
                school_id, roll_no, full_name, grade, student_phone, parent_phone, parent_name, status,
                email, parent_email,
                admission_date, dob, address_line1, address_line2, city, state, pincode,
                father_name, father_phone, father_occupation,
                mother_name, mother_phone, mother_occupation,
                guardian_name, guardian_relation, guardian_phone,
                commute_mode, commute_details
            )
            VALUES (
                %s, %s, %s, %s, %s, %s, %s, 'PRESENT',
                %s, %s,
                %s, %s, %s, %s, %s, %s, %s,
                %s, %s, %s,
                %s, %s, %s,
                %s, %s, %s,
                %s, %s
            )
            RETURNING *;
            """,
            (
                sid, roll_no, full_name, grade, student_phone, primary_phone, primary_parent,
                stu_email, parent_email,
                admission_date, dob, address_line1, address_line2, city, state_name, pincode,
                father_name, father_phone, father_occupation,
                mother_name, mother_phone, mother_occupation,
                guardian_name, guardian_relation, guardian_phone,
                commute_mode, commute_details,
            ),
        )
        student = dict(cur.fetchone())
        cur.execute("SELECT * FROM schools WHERE id = %s;", (sid,))
        sc_row = cur.fetchone()
        if sc_row:
            student["email"] = sync_student_auth_user(cur, student, dict(sc_row))
        ensure_and_sync_whatsapp_group(cur, sid, grade)
        ensure_and_sync_whatsapp_group(cur, sid, "ALL")
        record_activity_log(
            cur, sid, session, "ADD", "Student Details",
            f"Added new student {full_name} (Roll #{roll_no}) in Class {grade}",
            grade=grade, target_name=full_name, actor_view=x_actor_view,
        )
        conn.commit()
        return sanitize_student_row(student)
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail=f"Roll number already exists in Class {grade}")
    except psycopg2.errors.ForeignKeyViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="School not found")
    finally:
        cur.close()
        conn.close()


@app.put("/api/v1/students/{student_id}")
@app.patch("/api/v1/students/{student_id}")
def update_student(student_id: int, payload: StudentUpdate, _session: dict = Depends(require_roles("admin", "management", "teacher")), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    """Edit student core & profile details (teacher-defined fields, PUT or PATCH)."""
    data = fields_set(payload)
    sets, values = [], []

    if "roll_no" in data:
        roll_no = (data["roll_no"] or "").strip()
        if not roll_no or len(roll_no) > 10:
            raise HTTPException(status_code=400, detail="Roll number must be 1 to 10 characters")
        sets.append("roll_no = %s")
        values.append(roll_no)

    if "full_name" in data:
        full_name = clean_text(data["full_name"], 120)
        if len(full_name) < 2:
            raise HTTPException(status_code=400, detail="Student name is required")
        sets.append("full_name = %s")
        values.append(full_name)

    if "grade" in data:
        grade = clean_text(data["grade"], 40)
        if not grade:
            raise HTTPException(status_code=400, detail="Class/Section must be 1 to 40 characters")
        sets.append("grade = %s")
        values.append(grade)

    if "dob" in data:
        sets.append("dob = %s")
        values.append(validate_dob_ddmmyyyy(data["dob"]))

    if "pincode" in data:
        sets.append("pincode = %s")
        values.append(validate_pincode(data["pincode"]))

    text_field_limits = {
        "email": 160,
        "parent_email": 160,
        "admission_date": 20,
        "address_line1": 200,
        "address_line2": 200,
        "city": 80,
        "state": 80,
        "father_name": 120,
        "father_occupation": 100,
        "mother_name": 120,
        "mother_occupation": 100,
        "guardian_name": 120,
        "guardian_relation": 60,
        "commute_mode": 60,
        "commute_details": 240,
    }
    for col, limit in text_field_limits.items():
        if col in data:
            sets.append(f"{col} = %s")
            values.append(clean_text(data[col], limit))

    for phone_col in ("student_phone", "father_phone", "mother_phone", "guardian_phone"):
        if phone_col in data:
            sets.append(f"{phone_col} = %s")
            values.append(clean_phone(data[phone_col]))

    # Keep primary parent_phone & parent_name synced with Student Details contacts
    if "parent_phone" in data:
        sets.append("parent_phone = %s")
        values.append(clean_phone(data["parent_phone"]))
    elif any(k in data for k in ("father_phone", "mother_phone", "guardian_phone")):
        derived_phone = (
            clean_phone(data.get("father_phone"))
            or clean_phone(data.get("mother_phone"))
            or clean_phone(data.get("guardian_phone"))
            or ""
        )
        sets.append("parent_phone = %s")
        values.append(derived_phone)

    if "parent_name" in data:
        parent_name = clean_text(data["parent_name"], 120) or None
        sets.append("parent_name = %s")
        values.append(parent_name)
    elif any(k in data for k in ("father_name", "mother_name", "guardian_name")):
        derived_name = (
            clean_text(data.get("father_name"), 120)
            or clean_text(data.get("mother_name"), 120)
            or clean_text(data.get("guardian_name"), 120)
        )
        if derived_name:
            sets.append("parent_name = %s")
            values.append(derived_name)

    if "status" in data:
        new_status = normalize_attendance_status(data["status"])
        sets.append("status = %s")
        values.append(new_status)

    if "remarks" in data:
        remarks = data["remarks"].strip()[:2000] if data["remarks"] is not None else None
        sets.append("remarks = %s")
        values.append(remarks)

    for col in ("co_scholastic", "fee"):
        if col in data:
            val = data[col]
            if val is not None and len(json.dumps(val)) > 8000:
                raise HTTPException(status_code=400, detail=f"{col} is too large")
            sets.append(f"{col} = %s")
            values.append(Json(val) if val is not None else None)

    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id, grade FROM students WHERE id = %s;", (student_id,))
        prev_stu = cur.fetchone()
        cur.execute(
            f"UPDATE students SET {', '.join(sets)} WHERE id = %s RETURNING *;",
            (*values, student_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Student not found")
        if prev_stu and updated["grade"] != prev_stu["grade"]:
            cur.execute(
                """
                UPDATE auth_sessions
                SET meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('grade', %s)
                WHERE role = 'student' AND subject_id = %s;
                """,
                (updated["grade"], student_id),
            )
            ensure_and_sync_whatsapp_group(cur, updated["school_id"], prev_stu["grade"])
            ensure_and_sync_whatsapp_group(cur, updated["school_id"], updated["grade"])
            ensure_and_sync_whatsapp_group(cur, updated["school_id"], "ALL")
        cur.execute("SELECT * FROM schools WHERE id = %s;", (updated["school_id"],))
        sc_row = cur.fetchone()
        if sc_row:
            sync_student_auth_user(cur, dict(updated), dict(sc_row))
        changed_cols = ", ".join(sorted(data.keys())[:8]) + ("..." if len(data) > 8 else "")
        record_activity_log(
            cur, updated["school_id"], _session, "UPDATE", "Student Details",
            f"Updated student {updated['full_name']} (Roll #{updated['roll_no']}, Class {updated['grade']}): {changed_cols}",
            grade=updated["grade"], target_name=updated["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return sanitize_student_row(updated)
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="Roll number already exists in this class")
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/students/{student_id}")
def delete_student(student_id: int, _session: dict = Depends(require_roles("admin", "management", "teacher")), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id FROM students WHERE id = %s;", (student_id,))
        st_check = cur.fetchone()
        if not st_check:
            raise HTTPException(status_code=404, detail="Student not found")
        if _session.get("role") == "teacher":
            perms = get_school_permissions(cur, st_check["school_id"])
            if not perms.get("teacher", {}).get("features", {}).get("delete_students", False):
                raise HTTPException(status_code=403, detail="Forbidden: deleting students is disabled for Teachers.")
        cur.execute("DELETE FROM auth_users WHERE role = 'student' AND subject_id = %s;", (student_id,))
        cur.execute("DELETE FROM students WHERE id = %s RETURNING *;", (student_id,))
        deleted = cur.fetchone()
        if not deleted:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Student not found")
        record_activity_log(
            cur, deleted["school_id"], _session, "DELETE", "Student Details",
            f"Deleted student {deleted['full_name']} (Roll #{deleted['roll_no']}, Class {deleted['grade']})",
            grade=deleted["grade"], target_name=deleted["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return {"deleted": True, "id": deleted["id"], "student": sanitize_student_row(deleted)}
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/students/{student_id}/attendance")
def update_attendance(student_id: int, payload: AttendanceUpdate, _session: dict = Depends(require_roles("admin", "management", "teacher")), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    new_status = normalize_attendance_status(payload.status)
    today_iso = datetime.now().strftime("%Y-%m-%d")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "UPDATE students SET status = %s WHERE id = %s RETURNING *;",
            (new_status, student_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Student not found")
        cur.execute(
            """
            INSERT INTO attendance_history (student_id, school_id, att_date, status)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (student_id, att_date)
            DO UPDATE SET status = EXCLUDED.status;
            """,
            (student_id, updated["school_id"], today_iso, new_status),
        )
        record_activity_log(
            cur, updated["school_id"], _session, "ENTRY", "Attendance",
            f"Marked {updated['full_name']} (Roll #{updated['roll_no']}, Class {updated['grade']}) as {new_status} for {today_iso}",
            grade=updated["grade"], target_name=updated["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return sanitize_student_row(updated)
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/students/{student_id}/profile")
def update_profile(student_id: int, payload: ProfileUpdate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    """Parent name, report-card remarks, co-scholastic ratings and the fee record of one student."""
    data = fields_set(payload)
    sets, values = [], []
    for column in ("parent_name", "remarks", "co_scholastic", "fee"):
        if column not in data:
            continue
        value = data[column]
        if column in ("co_scholastic", "fee"):
            if value is not None and len(json.dumps(value)) > 8000:
                raise HTTPException(status_code=400, detail=f"{column} is too large")
            value = Json(value) if value is not None else None
        elif value is not None:
            value = value.strip()[:120] if column == "parent_name" else value.strip()[:2000]
        sets.append(f"{column} = %s")
        values.append(value)
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        f"UPDATE students SET {', '.join(sets)} WHERE id = %s RETURNING *;",
        (*values, student_id),
    )
    updated = cur.fetchone()
    if updated:
        changed = ", ".join(sorted(data.keys()))
        record_activity_log(
            cur, updated["school_id"], session, "UPDATE", "Progress Card (HPC)",
            f"Updated {changed} for {updated['full_name']} (Roll #{updated['roll_no']}, Class {updated['grade']})",
            grade=updated["grade"], target_name=updated["full_name"], actor_view=x_actor_view,
        )
    conn.commit()
    cur.close()
    conn.close()
    if not updated:
        raise HTTPException(status_code=404, detail="Student not found")
    return sanitize_student_row(updated)


# ---------- Class Diary & Assignments ----------

@app.get("/api/v1/diary")
def list_diary_entries(
    school_id: Optional[int] = None,
    grade: str = "5-A",
    session: Optional[dict] = Depends(get_optional_session),
):
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        _, live_grade = get_student_scope(cur, session)
        clean_grade = live_grade if live_grade else grade.strip()
        cur.execute(
            """
            SELECT id, school_id, grade, entry_type, subject, title, details, due_date, done
            FROM diary_entries
            WHERE school_id = %s AND grade = %s
            ORDER BY done ASC, id DESC;
            """,
            (sid, clean_grade),
        )
        return cur.fetchall()
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/diary")
def create_diary_entry(payload: DiaryCreate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    title = " ".join(payload.title.split())[:160]
    if not title:
        raise HTTPException(status_code=400, detail="Title is required")
    entry_type = (payload.entry_type or "ASSIGNMENT").strip().upper()
    if entry_type not in ("ASSIGNMENT", "DIARY"):
        entry_type = "ASSIGNMENT"
    grade = " ".join((payload.grade or "5-A").split())[:40] or "5-A"
    subject = " ".join((payload.subject or "General").split())[:100] or "General"
    details = (payload.details or "").strip()[:2000]
    due_date = (payload.due_date or "").strip()[:30]

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = payload.school_id if payload.school_id is not None else default_school_id(cur)
        cur.execute(
            """
            INSERT INTO diary_entries (school_id, grade, entry_type, subject, title, details, due_date, done)
            VALUES (%s, %s, %s, %s, %s, %s, %s, FALSE)
            RETURNING id, school_id, grade, entry_type, subject, title, details, due_date, done;
            """,
            (sid, grade, entry_type, subject, title, details, due_date),
        )
        row = cur.fetchone()
        record_activity_log(
            cur, sid, session, "ADD", "Assignments & Diary",
            f"Added {entry_type.lower()} '{title}' ({subject}) for Class {grade}",
            grade=grade, target_name=title, actor_view=x_actor_view,
        )
        conn.commit()
        return row
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/diary/{entry_id}")
def update_diary_entry(entry_id: int, payload: DiaryUpdate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    data = fields_set(payload)
    sets, values = [], []
    if "entry_type" in data:
        et = (data["entry_type"] or "ASSIGNMENT").strip().upper()
        if et in ("ASSIGNMENT", "DIARY"):
            sets.append("entry_type = %s")
            values.append(et)
    if "subject" in data:
        sets.append("subject = %s")
        values.append(" ".join((data["subject"] or "General").split())[:100] or "General")
    if "title" in data:
        title = " ".join((data["title"] or "").split())[:160]
        if not title:
            raise HTTPException(status_code=400, detail="Title cannot be empty")
        sets.append("title = %s")
        values.append(title)
    if "details" in data:
        sets.append("details = %s")
        values.append((data["details"] or "").strip()[:2000])
    if "due_date" in data:
        sets.append("due_date = %s")
        values.append((data["due_date"] or "").strip()[:30])
    if "done" in data and data["done"] is not None:
        sets.append("done = %s")
        values.append(bool(data["done"]))
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            f"UPDATE diary_entries SET {', '.join(sets)} WHERE id = %s "
            "RETURNING id, school_id, grade, entry_type, subject, title, details, due_date, done;",
            (*values, entry_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Diary entry not found")
        done_txt = f" (marked {'Completed' if updated['done'] else 'Pending'})" if "done" in data else ""
        record_activity_log(
            cur, updated["school_id"], session, "UPDATE", "Assignments & Diary",
            f"Updated {updated['entry_type'].lower()} '{updated['title']}' in Class {updated['grade']}{done_txt}",
            grade=updated["grade"], target_name=updated["title"], actor_view=x_actor_view,
        )
        conn.commit()
        return updated
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/diary/{entry_id}")
def delete_diary_entry(entry_id: int, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("DELETE FROM diary_entries WHERE id = %s RETURNING id, school_id, grade, entry_type, title;", (entry_id,))
        deleted = cur.fetchone()
        if not deleted:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Diary entry not found")
        record_activity_log(
            cur, deleted["school_id"], session, "DELETE", "Assignments & Diary",
            f"Deleted {deleted['entry_type'].lower()} '{deleted['title']}' from Class {deleted['grade']}",
            grade=deleted["grade"], target_name=deleted["title"], actor_view=x_actor_view,
        )
        conn.commit()
        return {"deleted": True, "id": entry_id}
    finally:
        cur.close()
        conn.close()


# ---------- Notice Board & Announcements (with Scheduled Publish & Auto-Expire) ----------

def _now_ist() -> datetime:
    """Return current naive IST datetime (UTC+05:30) so scheduled notices work reliably on cloud UTC hosts."""
    return datetime.utcnow() + timedelta(hours=5, minutes=30)


def _parse_schedule_dt(raw: Optional[str], end_of_day: bool = False) -> Optional[datetime]:
    s = (raw or "").strip()
    if not s:
        return None
    s = s.replace(" ", "T")
    for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(s[:19] if len(s) >= 19 else s, fmt)
            if fmt == "%Y-%m-%d" and end_of_day:
                dt = dt.replace(hour=23, minute=59, second=59)
            return dt
        except ValueError:
            continue
    return None


def _clean_schedule_str(raw: Optional[str]) -> str:
    s = (raw or "").strip().replace(" ", "T")[:19]
    if not s:
        return ""
    if _parse_schedule_dt(s) is None:
        raise HTTPException(status_code=400, detail="Schedule date/time must be in YYYY-MM-DD or YYYY-MM-DDTHH:MM format.")
    return s[:16] if "T" in s else s[:10]


def _enrich_notice_row(row: dict, now_dt: Optional[datetime] = None) -> dict:
    d = dict(row)
    now = now_dt or _now_ist()
    pub_raw = (d.get("publish_at") or "").strip()
    exp_raw = (d.get("expires_at") or "").strip()
    d["publish_at"] = pub_raw
    d["expires_at"] = exp_raw

    pub_dt = _parse_schedule_dt(pub_raw, end_of_day=False)
    exp_dt = _parse_schedule_dt(exp_raw, end_of_day=True)

    if exp_dt is not None and now > exp_dt:
        status = "EXPIRED"
    elif pub_dt is not None and now < pub_dt:
        status = "SCHEDULED"
    else:
        status = "LIVE"
    d["schedule_status"] = status
    return d


@app.get("/api/v1/notices")
def list_notices(
    school_id: Optional[int] = None,
    grade: str = "5-A",
    view: str = "management",
    include_scheduled: bool = True,
    session: Optional[dict] = Depends(get_optional_session),
):
    school_id = enforce_school_scope(session, school_id)
    eff_view = resolve_effective_view(view, session)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        _, live_grade = get_student_scope(cur, session)
        clean_grade = live_grade if live_grade else grade.strip()
        cur.execute(
            """
            SELECT id, school_id, grade, category, title, body, notice_date, pinned,
                   COALESCE(publish_at, '') AS publish_at, COALESCE(expires_at, '') AS expires_at
            FROM notices
            WHERE school_id = %s AND grade = %s
            ORDER BY pinned DESC, id DESC;
            """,
            (sid, clean_grade),
        )
        now = _now_ist()
        enriched = [_enrich_notice_row(r, now) for r in cur.fetchall()]
        # Students (or explicit live-only callers) ONLY see LIVE notices — scheduled & expired drop off automatically
        if eff_view == "student" or not include_scheduled:
            return [n for n in enriched if n["schedule_status"] == "LIVE"]
        return enriched
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/notices")
def create_notice(payload: NoticeCreate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    title = " ".join(payload.title.split())[:160]
    body = (payload.body or "").strip()[:2000]
    if not title or not body:
        raise HTTPException(status_code=400, detail="Notice title and body are required")
    category = (payload.category or "ANNOUNCEMENT").strip().upper()
    if category not in ("ANNOUNCEMENT", "NOTICE", "NEWSLETTER"):
        category = "ANNOUNCEMENT"
    grade = " ".join((payload.grade or "5-A").split())[:40] or "5-A"
    notice_date = (payload.notice_date or "").strip()[:30]
    publish_at = _clean_schedule_str(payload.publish_at)
    expires_at = _clean_schedule_str(payload.expires_at)

    pub_dt = _parse_schedule_dt(publish_at, end_of_day=False)
    exp_dt = _parse_schedule_dt(expires_at, end_of_day=True)
    if pub_dt and exp_dt and exp_dt <= pub_dt:
        raise HTTPException(status_code=400, detail="Auto-expire date/time must be after the scheduled publish date/time.")

    if not notice_date:
        notice_date = (publish_at[:10] if publish_at else _now_ist().strftime("%Y-%m-%d"))

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = payload.school_id if payload.school_id is not None else default_school_id(cur)
        cur.execute(
            """
            INSERT INTO notices (school_id, grade, category, title, body, notice_date, pinned, publish_at, expires_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id, school_id, grade, category, title, body, notice_date, pinned,
                      COALESCE(publish_at, '') AS publish_at, COALESCE(expires_at, '') AS expires_at;
            """,
            (sid, grade, category, title, body, notice_date, bool(payload.pinned), publish_at, expires_at),
        )
        row = _enrich_notice_row(cur.fetchone())
        sched_note = f" (scheduled: {publish_at})" if row["schedule_status"] == "SCHEDULED" else ""
        exp_note = f" [expires: {expires_at}]" if expires_at else ""
        record_activity_log(
            cur, sid, session, "ADD", "Notice Board",
            f"Published {category.lower()} '{title}' for {grade}{sched_note}{exp_note}",
            grade=grade, target_name=title, actor_view=x_actor_view,
        )
        conn.commit()
        return row
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/notices/{notice_id}")
def update_notice(notice_id: int, payload: NoticeUpdate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    data = fields_set(payload)
    sets, values = [], []
    if "category" in data:
        cat = (data["category"] or "ANNOUNCEMENT").strip().upper()
        if cat in ("ANNOUNCEMENT", "NOTICE", "NEWSLETTER"):
            sets.append("category = %s")
            values.append(cat)
    if "title" in data:
        title = " ".join((data["title"] or "").split())[:160]
        if not title:
            raise HTTPException(status_code=400, detail="Title cannot be empty")
        sets.append("title = %s")
        values.append(title)
    if "body" in data:
        body = (data["body"] or "").strip()[:2000]
        if not body:
            raise HTTPException(status_code=400, detail="Body cannot be empty")
        sets.append("body = %s")
        values.append(body)
    if "notice_date" in data:
        sets.append("notice_date = %s")
        values.append((data["notice_date"] or "").strip()[:30])
    if "pinned" in data and data["pinned"] is not None:
        sets.append("pinned = %s")
        values.append(bool(data["pinned"]))
    if "publish_at" in data:
        sets.append("publish_at = %s")
        values.append(_clean_schedule_str(data["publish_at"]))
    if "expires_at" in data:
        sets.append("expires_at = %s")
        values.append(_clean_schedule_str(data["expires_at"]))
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT publish_at, expires_at FROM notices WHERE id = %s;", (notice_id,))
        prev = cur.fetchone()
        if not prev:
            raise HTTPException(status_code=404, detail="Notice not found")
        eff_pub = _clean_schedule_str(data["publish_at"]) if "publish_at" in data else (prev.get("publish_at") or "")
        eff_exp = _clean_schedule_str(data["expires_at"]) if "expires_at" in data else (prev.get("expires_at") or "")
        p_dt = _parse_schedule_dt(eff_pub, end_of_day=False)
        e_dt = _parse_schedule_dt(eff_exp, end_of_day=True)
        if p_dt and e_dt and e_dt <= p_dt:
            raise HTTPException(status_code=400, detail="Auto-expire date/time must be after the scheduled publish date/time.")

        cur.execute(
            f"UPDATE notices SET {', '.join(sets)} WHERE id = %s "
            "RETURNING id, school_id, grade, category, title, body, notice_date, pinned, "
            "COALESCE(publish_at, '') AS publish_at, COALESCE(expires_at, '') AS expires_at;",
            (*values, notice_id),
        )
        updated = _enrich_notice_row(cur.fetchone())
        pin_txt = f" ({'Pinned' if updated['pinned'] else 'Unpinned'})" if "pinned" in data else ""
        record_activity_log(
            cur, updated["school_id"], session, "UPDATE", "Notice Board",
            f"Updated notice '{updated['title']}' in {updated['grade']}{pin_txt}",
            grade=updated["grade"], target_name=updated["title"], actor_view=x_actor_view,
        )
        conn.commit()
        return updated
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/notices/{notice_id}")
def delete_notice(notice_id: int, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("DELETE FROM notices WHERE id = %s RETURNING id, school_id, grade, title;", (notice_id,))
        deleted = cur.fetchone()
        if not deleted:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Notice not found")
        record_activity_log(
            cur, deleted["school_id"], session, "DELETE", "Notice Board",
            f"Deleted notice '{deleted['title']}' from {deleted['grade']}",
            grade=deleted["grade"], target_name=deleted["title"], actor_view=x_actor_view,
        )
        conn.commit()
        return {"deleted": True, "id": notice_id}
    finally:
        cur.close()
        conn.close()


# ---------- School-Defined Fee Structure & Student Fee Records ----------

def serialize_fee_item(row):
    if row is None:
        return None
    d = dict(row)
    d["amount"] = float(d["amount"])
    return d


@app.get("/api/v1/fee-structure")
def list_fee_structure(
    school_id: Optional[int] = None,
    grade: Optional[str] = None,
    include_all: bool = False,
):
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        if sid is not None:
            cur.execute("SELECT school_type FROM schools WHERE id = %s;", (sid,))
            srow = cur.fetchone()
            if srow:
                seed_default_fee_structure(cur, sid, srow["school_type"])
                conn.commit()
        if not include_all and grade and grade.strip() and grade.strip().upper() != "ALL":
            cur.execute(
                """
                SELECT id, school_id, grade, name, amount, frequency, mandatory
                FROM fee_structures
                WHERE school_id = %s AND (UPPER(grade) = 'ALL' OR grade = %s)
                ORDER BY mandatory DESC, id ASC;
                """,
                (sid, grade.strip()),
            )
        else:
            cur.execute(
                """
                SELECT id, school_id, grade, name, amount, frequency, mandatory
                FROM fee_structures
                WHERE school_id = %s
                ORDER BY CASE WHEN UPPER(grade) = 'ALL' THEN 0 ELSE 1 END, grade ASC, mandatory DESC, id ASC;
                """,
                (sid,),
            )
        return [serialize_fee_item(r) for r in cur.fetchall()]
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/fee-structure")
def create_fee_item(payload: FeeItemCreate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    name = clean_text(payload.name, 120)
    if not name:
        raise HTTPException(status_code=400, detail="Fee component name is required")
    if payload.amount < 0 or payload.amount > 10000000:
        raise HTTPException(status_code=400, detail="Fee amount must be 0 or greater")
    grade_raw = clean_text(payload.grade or "ALL", 40) or "ALL"
    grade = "ALL" if grade_raw.upper() == "ALL" else grade_raw
    freq = (payload.frequency or "MONTHLY").strip().upper()
    if freq not in ALLOWED_FEE_FREQUENCIES:
        freq = "MONTHLY"

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = payload.school_id if payload.school_id is not None else default_school_id(cur)
        cur.execute(
            """
            INSERT INTO fee_structures (school_id, grade, name, amount, frequency, mandatory)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id, school_id, grade, name, amount, frequency, mandatory;
            """,
            (sid, grade, name, payload.amount, freq, bool(payload.mandatory)),
        )
        row = cur.fetchone()
        record_activity_log(cur, sid, session, "ADD", "Fees & UPI", f"Added fee head '{name}' (Rs.{payload.amount}) for {grade}", grade=grade, target_name=name, actor_view=x_actor_view)
        conn.commit()
        return serialize_fee_item(row)
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail=f"Fee component '{name}' already exists for {grade}")
    except psycopg2.errors.ForeignKeyViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="School not found")
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/fee-structure/{item_id}")
def update_fee_item(item_id: int, payload: FeeItemUpdate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    data = fields_set(payload)
    sets, values = [], []
    if "name" in data:
        name = clean_text(data["name"], 120)
        if not name:
            raise HTTPException(status_code=400, detail="Fee component name cannot be empty")
        sets.append("name = %s")
        values.append(name)
    if "grade" in data:
        g_raw = clean_text(data["grade"] or "ALL", 40) or "ALL"
        sets.append("grade = %s")
        values.append("ALL" if g_raw.upper() == "ALL" else g_raw)
    if "amount" in data:
        amt = data["amount"]
        if amt is None or amt < 0 or amt > 10000000:
            raise HTTPException(status_code=400, detail="Fee amount must be 0 or greater")
        sets.append("amount = %s")
        values.append(amt)
    if "frequency" in data:
        freq = (data["frequency"] or "MONTHLY").strip().upper()
        if freq in ALLOWED_FEE_FREQUENCIES:
            sets.append("frequency = %s")
            values.append(freq)
    if "mandatory" in data and data["mandatory"] is not None:
        sets.append("mandatory = %s")
        values.append(bool(data["mandatory"]))
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            f"UPDATE fee_structures SET {', '.join(sets)} WHERE id = %s "
            "RETURNING id, school_id, grade, name, amount, frequency, mandatory;",
            (*values, item_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Fee component not found")
        record_activity_log(cur, updated["school_id"], session, "UPDATE", "Fees & UPI", f"Updated fee head '{updated['name']}' (Rs.{updated['amount']})", grade=updated["grade"], target_name=updated["name"], actor_view=x_actor_view)
        conn.commit()
        return serialize_fee_item(updated)
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="A fee component with this name already exists for this scope")
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/fee-structure/{item_id}")
def delete_fee_item(item_id: int, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("DELETE FROM fee_structures WHERE id = %s RETURNING id, school_id, grade, name;", (item_id,))
        deleted = cur.fetchone()
        if not deleted:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Fee component not found")
        record_activity_log(cur, deleted["school_id"], session, "DELETE", "Fees & UPI", f"Deleted fee head '{deleted['name']}'", grade=deleted["grade"], target_name=deleted["name"], actor_view=x_actor_view)
        conn.commit()
        return {"deleted": True, "id": item_id}
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/students/{student_id}/fee")
def update_student_fee(student_id: int, payload: StudentFeeUpdate, _session: dict = Depends(require_roles("admin", "management"))):
    """Record or update a student's fee balance, partial/full payment, or waiver record (JSONB)."""
    val = normalize_fee_record(payload.fee)
    if val is not None and len(json.dumps(val)) > 16000:
        raise HTTPException(status_code=400, detail="Fee record is too large")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "UPDATE students SET fee = %s WHERE id = %s RETURNING *;",
            (Json(val) if val is not None else None, student_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Student not found")
        conn.commit()
        return sanitize_student_row(updated)
    finally:
        cur.close()
        conn.close()


# ---------- Schools & Main Admin Provisioning ----------

def fetch_school_stats(cur, school_id: int) -> dict:
    def _cnt(tbl: str) -> int:
        cur.execute(f"SELECT COUNT(*) AS cnt FROM {tbl} WHERE school_id = %s;", (school_id,))
        return int(cur.fetchone()["cnt"] or 0)

    return {
        "students": _cnt("students"),
        "teachers": _cnt("teachers"),
        "management_members": _cnt("management_members"),
        "auth_users": _cnt("auth_users"),
        "classes": _cnt("classes"),
        "tests": _cnt("tests"),
        "events": _cnt("calendar_events"),
        "whatsapp_groups": _cnt("whatsapp_groups"),
        "certificates": _cnt("certificates"),
        "fee_heads": _cnt("fee_structures"),
        "activity_logs": _cnt("activity_logs"),
        "leave_requests": _cnt("leave_requests"),
        "teacher_schedules": _cnt("teacher_schedules"),
    }


def generate_unique_udise(cur) -> str:
    base_num = int(datetime.now().strftime("%y%m%d%H%M"))
    for offset in range(1000):
        candidate = f"29{(base_num + offset) % 1000000000:09d}"
        cur.execute("SELECT 1 FROM schools WHERE udise = %s;", (candidate,))
        if not cur.fetchone():
            return candidate
    return "29999999999"


@app.get("/api/v1/schools")
def list_schools():
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM schools ORDER BY COALESCE(is_default, FALSE) DESC, id ASC;")
        rows = cur.fetchall()
        return [serialize_school_row(r, stats=fetch_school_stats(cur, r["id"])) for r in rows]
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/schools/by-slug/{org_slug}")
def get_school_by_slug_protected(org_slug: str, session: dict = Depends(get_current_session)):
    """
    Step 3 & Step 4 (Crucial Security Check):
    Resolves an organization by its URL slug and strictly verifies that the logged-in user
    is a member of that organization. If not, blocks access (403) and returns the user's
    own organization slug so the frontend redirects them safely back to /{own_slug}/dashboard.
    """
    clean_slug = re.sub(r"[^a-z0-9-]+", "", (org_slug or "").strip().lower())
    if not clean_slug or clean_slug in RESERVED_SLUGS:
        raise HTTPException(status_code=404, detail="Organization not found.")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM schools WHERE LOWER(slug) = LOWER(%s) LIMIT 1;", (clean_slug,))
        target = cur.fetchone()
        if not target:
            raise HTTPException(status_code=404, detail=f"Organization '{clean_slug}' not found.")
        if (target.get("status") or "ACTIVE").upper() != "ACTIVE" and session["role"] != "admin":
            raise HTTPException(status_code=403, detail=f"Access for {target['short_name']} is currently paused.")

        role = session["role"]
        if role != "admin":
            sess_sid = session.get("school_id")
            assoc = (session.get("meta") or {}).get("associated_schools") or []
            allowed_ids = {int(s["id"]) for s in assoc if s.get("id") is not None}
            if sess_sid is not None:
                allowed_ids.add(int(sess_sid))

            # Also check live auth_users membership in case Admin added this user to another school after login
            auth_uid = (session.get("meta") or {}).get("auth_user_id")
            if int(target["id"]) not in allowed_ids and auth_uid:
                cur.execute("SELECT * FROM auth_users WHERE id = %s;", (auth_uid,))
                au_row = cur.fetchone()
                if au_row:
                    live_assoc = _find_associated_schools_for_user(cur, role, dict(au_row))
                    assoc = live_assoc
                    allowed_ids = {int(s["id"]) for s in live_assoc if s.get("id") is not None}

            if int(target["id"]) not in allowed_ids:
                own_slug = ""
                if sess_sid is not None:
                    cur.execute("SELECT slug, short_name, udise FROM schools WHERE id = %s;", (sess_sid,))
                    own_sc = cur.fetchone()
                    if own_sc:
                        own_slug = own_sc.get("slug") or make_school_slug(own_sc["short_name"], own_sc["udise"])
                raise HTTPException(
                    status_code=403,
                    detail={
                        "code": "ORG_ACCESS_DENIED",
                        "message": f"Access denied: your account is not a member of '{target['short_name']}'.",
                        "redirect_slug": own_slug,
                        "redirect_url": f"/{own_slug}/dashboard" if own_slug else "/login/management",
                    },
                )

            # Multi-school member navigated directly to another of their own orgs -> bind session to it
            if sess_sid is None or int(sess_sid) != int(target["id"]):
                matched_entry = next((s for s in assoc if int(s["id"]) == int(target["id"])), None)
                new_sub_id = (matched_entry.get("subject_id") if matched_entry else None) or session.get("subject_id")
                cur.execute(
                    "UPDATE auth_sessions SET school_id = %s, subject_id = %s, meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('school_slug', %s) WHERE token = %s;",
                    (target["id"], new_sub_id, target["slug"], session["token"]),
                )
                conn.commit()

        return serialize_school_row(target, stats=fetch_school_stats(cur, target["id"]))
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/schools/{school_id}")
def get_school_by_id(school_id: int):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM schools WHERE id = %s;", (school_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="School not found")
        return serialize_school_row(row, stats=fetch_school_stats(cur, school_id))
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/schools")
def add_school(payload: SchoolCreate, _session: dict = Depends(require_roles("admin"))):
    name = " ".join(payload.name.split())
    school_type = (payload.school_type or "GOVERNMENT").strip().upper()
    short_name = " ".join((payload.short_name or "").split()) or name
    branch = clean_text(payload.branch, 120) or "Main Campus"
    address = " ".join((payload.address or "").split())
    upi_id = clean_text(payload.upi_id, 120)
    upi_payee = clean_text(payload.upi_payee_name, 120) or short_name[:120]

    if len(name) < 3:
        raise HTTPException(status_code=400, detail="School name must be at least 3 characters")
    if school_type not in ("GOVERNMENT", "LOW_FEE_PRIVATE"):
        raise HTTPException(status_code=400, detail="Invalid school type")
    if upi_id and "@" not in upi_id:
        raise HTTPException(status_code=400, detail="Enter a valid UPI ID (e.g. schoolname@sbi)")

    conn = get_conn()
    cur = conn.cursor()
    try:
        raw_udise = (payload.udise or "").strip()
        if not raw_udise:
            udise = generate_unique_udise(cur)
        else:
            if not re.fullmatch(r"\d{11}", raw_udise):
                raise HTTPException(status_code=400, detail="UDISE code must be exactly 11 digits (or leave blank to auto-assign)")
            udise = raw_udise

        raw_fa = normalize_feature_access(payload.feature_access) if payload.feature_access is not None else None
        ed_level = infer_education_level(
            name,
            short_name,
            explicit_level=payload.education_level,
            feature_access=raw_fa,
            allow_explicit_k10=False,
        )
        if ed_level not in ALLOWED_EDUCATION_LEVELS:
            ed_level = "K10_SCHOOL"
        if raw_fa is not None:
            feat_access = raw_fa
            if ed_level != "K10_SCHOOL" and not any(feat_access["modules"].get(k) for k in COLLEGE_FEATURE_KEYS):
                _def_fa = _default_feature_access_for_level(ed_level)
                for _ck in COLLEGE_FEATURE_KEYS:
                    feat_access["modules"][_ck] = _def_fa["modules"][_ck]
        else:
            feat_access = _default_feature_access_for_level(ed_level)
        desired_slug = (payload.slug or "").strip() or short_name
        slug = ensure_unique_school_slug(cur, desired_slug)
        domain_email = normalize_domain_email(payload.domain_email, slug, short_name, udise)
        logo_url = clean_text(payload.logo_url, 500)
        primary_color = clean_hex_color(payload.primary_color, "#059669" if school_type == "GOVERNMENT" else "#4f46e5")
        welcome_message = clean_text(payload.welcome_message, 240) or f"Welcome to {short_name}"

        cur.execute("SELECT COUNT(*) AS cnt FROM schools;")
        is_first = cur.fetchone()["cnt"] == 0
        make_def = bool(payload.is_default) or is_first
        if make_def:
            cur.execute("UPDATE schools SET is_default = FALSE;")

        login_urls = build_school_login_urls(slug)
        cur.execute(
            """
            INSERT INTO schools (
                name, short_name, branch, domain_email, logo_url, primary_color, welcome_message,
                udise, school_type, education_level, address, upi_id, upi_payee_name,
                slug, login_urls, status, is_default, feature_access
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'ACTIVE', %s, %s)
            RETURNING *;
            """,
            (
                name[:160], short_name[:80], branch, domain_email, logo_url, primary_color, welcome_message,
                udise, school_type, ed_level, address[:240],
                upi_id, upi_payee, slug, Json(login_urls), make_def, Json(feat_access),
            ),
        )
        school = cur.fetchone()
        sync_classes_for_education_level(cur, school["id"], ed_level)
        seed_default_fee_structure(cur, school["id"], school_type)
        ensure_and_sync_whatsapp_group(cur, school["id"], "ALL")
        cur.execute("SELECT label FROM classes WHERE school_id = %s ORDER BY grade_num ASC, section ASC LIMIT 1;", (school["id"],))
        _first_cls = cur.fetchone()
        if _first_cls:
            ensure_and_sync_whatsapp_group(cur, school["id"], _first_cls["label"])
        # Newly created schools/colleges start with zero members and zero sample calendar events (added manually)
        seed_default_auth_accounts(cur)
        stats = fetch_school_stats(cur, school["id"])
        conn.commit()
        return serialize_school_row(school, stats=stats)
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="A school with this UDISE code already exists")
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/schools/{school_id}")
def update_school(school_id: int, payload: SchoolUpdate, _session: dict = Depends(require_roles("admin"))):
    """Main Admin endpoint to update a school's specified name, profile, status, or feature/system access."""
    data = fields_set(payload)
    sets, values = [], []
    if "name" in data and data["name"] is not None:
        nm = " ".join(str(data["name"]).split())
        if len(nm) < 3:
            raise HTTPException(status_code=400, detail="School name must be at least 3 characters")
        sets.append("name = %s")
        values.append(nm[:160])
    explicit_slug = None
    if "short_name" in data and data["short_name"] is not None:
        sn = " ".join(str(data["short_name"]).split())
        if len(sn) < 2:
            raise HTTPException(status_code=400, detail="Short name must be at least 2 characters")
        sets.append("short_name = %s")
        values.append(sn[:80])
    if "slug" in data and data["slug"] is not None:
        raw_s = (data["slug"] or "").strip()
        if raw_s:
            explicit_slug = make_school_slug(raw_s)
    if "logo_url" in data and data["logo_url"] is not None:
        sets.append("logo_url = %s")
        values.append(clean_text(data["logo_url"], 500))
    if "primary_color" in data and data["primary_color"] is not None:
        sets.append("primary_color = %s")
        values.append(clean_hex_color(data["primary_color"]))
    if "welcome_message" in data and data["welcome_message"] is not None:
        sets.append("welcome_message = %s")
        values.append(clean_text(data["welcome_message"], 240))
    if "udise" in data and data["udise"] is not None:
        ud = str(data["udise"]).strip()
        if not re.fullmatch(r"\d{11}", ud):
            raise HTTPException(status_code=400, detail="UDISE code must be exactly 11 digits")
        sets.append("udise = %s")
        values.append(ud)
    if "school_type" in data and data["school_type"] is not None:
        st = str(data["school_type"]).strip().upper()
        if st not in ("GOVERNMENT", "LOW_FEE_PRIVATE"):
            raise HTTPException(status_code=400, detail="Invalid school type")
        sets.append("school_type = %s")
        values.append(st)
    if "education_level" in data and data["education_level"] is not None:
        el = str(data["education_level"]).strip().upper()
        if el not in ALLOWED_EDUCATION_LEVELS:
            raise HTTPException(status_code=400, detail="Invalid education_level")
        sets.append("education_level = %s")
        values.append(el)
    if "branch" in data and data["branch"] is not None:
        sets.append("branch = %s")
        values.append(clean_text(data["branch"], 120))
    if "domain_email" in data and data["domain_email"] is not None:
        dom_e = normalize_domain_email(data["domain_email"])
        sets.append("domain_email = %s")
        values.append(dom_e)
    if "address" in data and data["address"] is not None:
        sets.append("address = %s")
        values.append(" ".join(str(data["address"]).split())[:240])
    if "upi_id" in data and data["upi_id"] is not None:
        u = clean_text(data["upi_id"], 120)
        if u and "@" not in u:
            raise HTTPException(status_code=400, detail="Enter a valid UPI ID (e.g. schoolname@sbi)")
        sets.append("upi_id = %s")
        values.append(u)
    if "upi_payee_name" in data and data["upi_payee_name"] is not None:
        sets.append("upi_payee_name = %s")
        values.append(clean_text(data["upi_payee_name"], 120))
    if "status" in data and data["status"] is not None:
        sts = str(data["status"]).strip().upper()
        if sts not in ("ACTIVE", "SUSPENDED"):
            raise HTTPException(status_code=400, detail="Status must be ACTIVE or SUSPENDED")
        sets.append("status = %s")
        values.append(sts)
    if "feature_access" in data and data["feature_access"] is not None:
        sets.append("feature_access = %s")
        values.append(Json(normalize_feature_access(data["feature_access"])))
    if "ui_preferences" in data and data["ui_preferences"] is not None:
        sets.append("ui_preferences = %s")
        values.append(Json(normalize_ui_preferences(data["ui_preferences"])))

    make_def = data.get("is_default")
    if make_def is not None:
        sets.append("is_default = %s")
        values.append(bool(make_def))

    if not sets and explicit_slug is None:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        uniq_slug = None
        if explicit_slug is not None:
            uniq_slug = ensure_unique_school_slug(cur, explicit_slug, exclude_school_id=school_id)
            sets.append("slug = %s")
            values.append(uniq_slug)
            sets.append("login_urls = %s")
            values.append(Json(build_school_login_urls(uniq_slug)))
        if make_def is True:
            cur.execute("UPDATE schools SET is_default = FALSE WHERE id != %s;", (school_id,))
        cur.execute(
            f"UPDATE schools SET {', '.join(sets)} WHERE id = %s RETURNING *;",
            (*values, school_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="School not found")
        if uniq_slug is not None:
            cur.execute(
                "UPDATE auth_sessions SET meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('school_slug', %s) WHERE school_id = %s;",
                (uniq_slug, school_id),
            )
        if "education_level" in data and data["education_level"] is not None:
            sync_classes_for_education_level(cur, school_id, str(data["education_level"]).strip().upper())
        if "domain_email" in data:
            sync_all_school_auth_users(cur, school_id)
        stats = fetch_school_stats(cur, school_id)
        conn.commit()
        return serialize_school_row(updated, stats=stats)
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="A school with this UDISE code already exists")
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/schools/{school_id}/ui-preferences")
def update_school_ui_preferences(
    school_id: int,
    payload: dict,
    session: dict = Depends(require_roles("admin", "management")),
):
    """Update DB-backed UI layout preferences (scrollable sidebar & Active Class visibility)."""
    enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT ui_preferences FROM schools WHERE id = %s;", (school_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="School not found")
        merged = {**normalize_ui_preferences(row.get("ui_preferences")), **(payload if isinstance(payload, dict) else {})}
        normalized = normalize_ui_preferences(merged)
        cur.execute(
            "UPDATE schools SET ui_preferences = %s WHERE id = %s RETURNING *;",
            (Json(normalized), school_id),
        )
        updated = cur.fetchone()
        stats = fetch_school_stats(cur, school_id)
        conn.commit()
        return serialize_school_row(updated, stats=stats)
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/schools/{school_id}/grant-all")
def grant_all_school_access(school_id: int, _session: dict = Depends(require_roles("admin"))):
    """Main Admin 1-click grant: enables ALL prototype features, main system, database & app access for a school."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        full_all = {
            "platforms": {k: True for k in DEFAULT_SCHOOL_FEATURE_ACCESS["platforms"]},
            "modules": {k: True for k in DEFAULT_SCHOOL_FEATURE_ACCESS["modules"]},
        }
        cur.execute(
            "UPDATE schools SET status = 'ACTIVE', feature_access = %s WHERE id = %s RETURNING *;",
            (Json(full_all), school_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="School not found")
        stats = fetch_school_stats(cur, school_id)
        conn.commit()
        return serialize_school_row(updated, stats=stats)
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/schools/{school_id}/set-default")
def set_default_school(school_id: int, _session: dict = Depends(require_roles("admin"))):
    """Main Admin sets the default school loaded by /prototype and React App when no school_id param is passed."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id FROM schools WHERE id = %s;", (school_id,))
        if not cur.fetchone():
            raise HTTPException(status_code=404, detail="School not found")
        cur.execute("UPDATE schools SET is_default = FALSE;")
        cur.execute("UPDATE schools SET is_default = TRUE WHERE id = %s RETURNING *;", (school_id,))
        updated = cur.fetchone()
        stats = fetch_school_stats(cur, school_id)
        conn.commit()
        return serialize_school_row(updated, stats=stats)
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/schools/{school_id}")
def delete_school(school_id: int, _session: dict = Depends(require_roles("admin"))):
    """Main Admin deletes a school and all its isolated tenant records cleanly."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM schools WHERE id = %s;", (school_id,))
        school = cur.fetchone()
        if not school:
            raise HTTPException(status_code=404, detail="School not found")
        was_default = bool(school.get("is_default"))
        # Delete students explicitly first (students.school_id FK has no ON DELETE CASCADE on legacy schemas)
        cur.execute("DELETE FROM students WHERE school_id = %s;", (school_id,))
        cur.execute("DELETE FROM schools WHERE id = %s RETURNING id, name;", (school_id,))
        deleted = cur.fetchone()
        if was_default:
            cur.execute("UPDATE schools SET is_default = TRUE WHERE id = (SELECT id FROM schools ORDER BY id ASC LIMIT 1);")
        conn.commit()
        return {"deleted": True, "id": deleted["id"], "name": deleted["name"]}
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/admin/overview")
def get_admin_system_overview(session: Optional[dict] = Depends(get_optional_session)):
    """Main Admin Team overview of the Main System, PostgreSQL Database tables, and provisioned schools."""
    if session is not None and session.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Main Admin access required.")
    conn = get_conn()
    cur = conn.cursor()
    try:
        if session is None:
            cur.execute("SELECT COUNT(*) AS total, SUM(CASE WHEN UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE' THEN 1 ELSE 0 END) AS active FROM schools;")
            agg = cur.fetchone()
            return {
                "status": "HEALTHY",
                "school_count": int(agg["total"] or 0),
                "active_schools": int(agg["active"] or 0),
            }
        tables = [
            "schools", "auth_users", "classes", "management_members", "students", "teachers", "tests", "subjects",
            "student_marks", "diary_entries", "notices", "fee_structures",
            "certificates", "ptm_slots", "whatsapp_groups", "calendar_events",
            "calendar_reminders", "teacher_reviews", "dpdp_audit_logs", "activity_logs", "leave_requests", "teacher_schedules", "college_academic_records",
        ]
        table_counts = {}
        for tbl in tables:
            cur.execute(f"SELECT COUNT(*) AS cnt FROM {tbl};")
            table_counts[tbl] = int(cur.fetchone()["cnt"] or 0)

        cur.execute("SELECT version() AS pg_version;")
        pg_ver = cur.fetchone()["pg_version"]
        cur.execute("SELECT * FROM schools ORDER BY COALESCE(is_default, FALSE) DESC, id ASC;")
        schools = [serialize_school_row(r, stats=fetch_school_stats(cur, r["id"])) for r in cur.fetchall()]

        return {
            "status": "HEALTHY",
            "company_name": COMPANY_NAME,
            "product_name": PRODUCT_NAME,
            "neon_project": NEON_PROJECT_NAME,
            "database_provider": get_db_provider_label(),
            "database_name": get_db_display_info()[0],
            "database_host": get_db_display_info()[1],
            "postgres_version": pg_ver.split(",")[0] if pg_ver else "PostgreSQL",
            "table_counts": table_counts,
            "school_count": len(schools),
            "active_schools": sum(1 for s in schools if s["status"] == "ACTIVE"),
            "schools": schools,
        }
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/admin/details")
def get_admin_details(_session: dict = Depends(require_roles("admin"))):
    """Return Main Admin profile details (username, mobile number, email address)."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        seed_default_auth_accounts(cur)
        cur.execute(
            "SELECT id, identifier, username, email, mobile, display_name, security_pin, "
            "TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS created_at, "
            "TO_CHAR(last_login_at, 'YYYY-MM-DD HH24:MI') AS last_login_at "
            "FROM auth_users WHERE role = 'admin' ORDER BY id ASC LIMIT 1;"
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Admin account not found")
        d = dict(row)
        d["username"] = d.get("username") or d["identifier"]
        d["email"] = d.get("email") or d["identifier"]
        d["mobile"] = d.get("mobile") or ""
        conn.commit()
        return d
    finally:
        cur.close()
        conn.close()


@app.put("/api/v1/admin/details")
@app.patch("/api/v1/admin/details")
def update_admin_details(payload: AdminDetailsUpdate, session: dict = Depends(require_roles("admin"))):
    """Update Main Admin username, mobile number, email address, display name, PIN, or password."""
    data = fields_set(payload)
    sets, values = [], []
    if "username" in data and data["username"] is not None:
        uname = clean_text(data["username"], 120)
        if len(uname) < 2:
            raise HTTPException(status_code=400, detail="Admin username must be at least 2 characters.")
        sets.append("username = %s")
        values.append(uname)
    if "email" in data and data["email"] is not None:
        em = clean_text(data["email"], 160).lower()
        if not em or "@" not in em:
            raise HTTPException(status_code=400, detail="Enter a valid Admin email address.")
        sets.append("email = %s")
        values.append(em)
        sets.append("identifier = %s")
        values.append(em)
    if "mobile" in data and data["mobile"] is not None:
        mob = re.sub(r"\D+", "", data["mobile"])
        if mob and not (10 <= len(mob) <= 15):
            raise HTTPException(status_code=400, detail="Mobile number must be 10 to 15 digits.")
        sets.append("mobile = %s")
        values.append(mob)
    if "display_name" in data and data["display_name"] is not None:
        dn = clean_text(data["display_name"], 160)
        if len(dn) < 2:
            raise HTTPException(status_code=400, detail="Display name is required.")
        sets.append("display_name = %s")
        values.append(dn)
    if "security_pin" in data and data["security_pin"] is not None:
        pin = clean_text(data["security_pin"], 12)
        sets.append("security_pin = %s")
        values.append(pin)
    if "new_password" in data and data["new_password"]:
        pw = str(data["new_password"]).strip()
        if len(pw) < 4:
            raise HTTPException(status_code=400, detail="New password must be at least 4 characters.")
        sets.append("password_hash = %s")
        values.append(hash_password(pw))
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")
    sets.append("updated_at = CURRENT_TIMESTAMP")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id FROM auth_users WHERE role = 'admin' ORDER BY id ASC LIMIT 1;")
        adm = cur.fetchone()
        if not adm:
            raise HTTPException(status_code=404, detail="Admin account not found")
        cur.execute(
            f"UPDATE auth_users SET {', '.join(sets)} WHERE id = %s "
            "RETURNING id, identifier, username, email, mobile, display_name, security_pin;",
            (*values, adm["id"]),
        )
        updated = dict(cur.fetchone())
        cur.execute(
            "UPDATE auth_sessions SET display_name = %s WHERE role = 'admin';",
            (updated["display_name"],),
        )
        conn.commit()
        return updated
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/admin/users")
def list_admin_auth_users(
    role: Optional[str] = None,
    school_id: Optional[int] = None,
    _session: dict = Depends(require_roles("admin")),
):
    """Central Admin Database directory of all user login accounts across Admin, Management, Teachers, and Students."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        seed_default_auth_accounts(cur)
        clauses = ["1=1"]
        params = []
        if role and role.strip().lower() in ("admin", "management", "teacher", "student"):
            clauses.append("u.role = %s")
            params.append(role.strip().lower())
        if school_id is not None:
            clauses.append("u.school_id = %s")
            params.append(school_id)
        cur.execute(
            f"""
            SELECT u.id, u.role, u.school_id, u.subject_id, u.identifier,
                   COALESCE(NULLIF(u.username, ''), u.identifier) AS username,
                   COALESCE(u.email, '') AS email,
                   COALESCE(u.mobile, '') AS mobile,
                   COALESCE(u.parent_email, '') AS parent_email,
                   u.display_name, u.is_active,
                   COALESCE(sc.short_name, 'Central Control') AS school_name,
                   COALESCE(sc.domain_email, '') AS school_domain_email,
                   TO_CHAR(u.last_login_at, 'YYYY-MM-DD HH24:MI') AS last_login_at,
                   TO_CHAR(u.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
            FROM auth_users u
            LEFT JOIN schools sc ON sc.id = u.school_id
            WHERE {' AND '.join(clauses)}
            ORDER BY CASE u.role WHEN 'admin' THEN 1 WHEN 'management' THEN 2 WHEN 'teacher' THEN 3 ELSE 4 END, u.school_id ASC NULLS FIRST, u.id ASC;
            """,
            tuple(params),
        )
        rows = [dict(r) for r in cur.fetchall()]
        conn.commit()
        return rows
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/admin/users/{user_id}")
def update_admin_auth_user(
    user_id: int,
    payload: AdminAuthUserUpdate,
    _session: dict = Depends(require_roles("admin")),
):
    """Allow Main Admin to update a user's login username, email, mobile, status, or reset password."""
    data = fields_set(payload)
    sets, values = [], []
    if "username" in data and data["username"] is not None:
        un = clean_text(data["username"], 160).lower()
        if not un:
            raise HTTPException(status_code=400, detail="Username cannot be empty")
        sets.append("username = %s")
        values.append(un)
        sets.append("identifier = %s")
        values.append(un)
    if "email" in data and data["email"] is not None:
        sets.append("email = %s")
        values.append(clean_text(data["email"], 160).lower())
    if "mobile" in data and data["mobile"] is not None:
        sets.append("mobile = %s")
        values.append(re.sub(r"\D+", "", data["mobile"])[:15])
    if "parent_email" in data and data["parent_email"] is not None:
        sets.append("parent_email = %s")
        values.append(clean_text(data["parent_email"], 160).lower())
    if "display_name" in data and data["display_name"] is not None:
        sets.append("display_name = %s")
        values.append(clean_text(data["display_name"], 160))
    if "is_active" in data and data["is_active"] is not None:
        sets.append("is_active = %s")
        values.append(bool(data["is_active"]))
    if "new_password" in data and data["new_password"]:
        pw = str(data["new_password"]).strip()
        if len(pw) < 4:
            raise HTTPException(status_code=400, detail="Password must be at least 4 characters.")
        sets.append("password_hash = %s")
        values.append(hash_password(pw))
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")
    sets.append("updated_at = CURRENT_TIMESTAMP")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            f"UPDATE auth_users SET {', '.join(sets)} WHERE id = %s RETURNING id, role, school_id, subject_id, username, email, mobile, parent_email, display_name, is_active;",
            (*values, user_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="User login record not found")
        if updated["role"] == "teacher" and updated.get("subject_id") and data.get("new_password"):
            cur.execute("UPDATE teachers SET login_pin = %s WHERE id = %s;", (str(data["new_password"]).strip()[:20], updated["subject_id"]))
        if updated["role"] == "student" and updated.get("subject_id") and "username" in data:
            cur.execute("UPDATE students SET email = %s WHERE id = %s;", (updated["username"], updated["subject_id"]))
        conn.commit()
        return dict(updated)
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/schools/{school_id}/upi")
def update_school_upi(school_id: int, payload: SchoolUpiUpdate, session: dict = Depends(require_roles("admin", "management"))):
    enforce_school_scope(session, school_id)
    upi_id = clean_text(payload.upi_id, 120)
    if upi_id and "@" not in upi_id:
        raise HTTPException(status_code=400, detail="Enter a valid UPI ID (e.g. schoolname@sbi)")
    payee_name = clean_text(payload.upi_payee_name, 120)
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "UPDATE schools SET upi_id = %s, upi_payee_name = %s WHERE id = %s RETURNING *;",
            (upi_id, payee_name, school_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="School not found")
        conn.commit()
        return serialize_school_row(updated)
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/schools/{school_id}/permissions")
def get_role_permissions_endpoint(school_id: int):
    """Return Management-controlled permissions for Teacher View and Student View."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, role_permissions FROM schools WHERE id = %s;", (school_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="School not found")
        return {
            "school_id": school_id,
            "role_permissions": normalize_role_permissions(row.get("role_permissions")),
        }
    finally:
        cur.close()
        conn.close()


@app.put("/api/v1/schools/{school_id}/permissions")
@app.patch("/api/v1/schools/{school_id}/permissions")
def update_role_permissions_endpoint(school_id: int, payload: RolePermissionsUpdate, session: dict = Depends(require_roles("admin", "management"))):
    enforce_school_scope(session, school_id)
    """Management endpoint to configure section, field, and feature permissions for Teacher View & Student View."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, role_permissions FROM schools WHERE id = %s;", (school_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="School not found")
        current = normalize_role_permissions(row.get("role_permissions"))
        data = fields_set(payload)
        merged_raw = {
            "teacher": data.get("teacher", current["teacher"]),
            "student": data.get("student", current["student"]),
        }
        normalized = normalize_role_permissions(merged_raw)
        cur.execute(
            "UPDATE schools SET role_permissions = %s WHERE id = %s RETURNING *;",
            (Json(normalized), school_id),
        )
        updated = cur.fetchone()
        conn.commit()
        return serialize_school_row(updated)
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/schools/{school_id}/permissions/reset")
def reset_role_permissions_endpoint(school_id: int, session: dict = Depends(require_roles("admin", "management"))):
    enforce_school_scope(session, school_id)
    """Reset Teacher View and Student View permissions back to recommended defaults."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        normalized = normalize_role_permissions(None)
        cur.execute(
            "UPDATE schools SET role_permissions = %s WHERE id = %s RETURNING *;",
            (Json(normalized), school_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="School not found")
        conn.commit()
        return serialize_school_row(updated)
    finally:
        cur.close()
        conn.close()


# ---------- Feature 1: 4-Voice PARAKH HPC & 10-Second Micro-Logs ----------

@app.get("/api/v1/students/{student_id}/parakh")
def get_student_parakh(student_id: int, session: Optional[dict] = Depends(get_optional_session)):
    conn = get_conn()
    cur = conn.cursor()
    try:
        stu_scope_id, _ = get_student_scope(cur, session)
        if stu_scope_id is not None and int(student_id) != stu_scope_id:
            raise HTTPException(status_code=403, detail="Students can only view their own PARAKH progress card.")
        cur.execute("SELECT * FROM students WHERE id = %s;", (student_id,))
        stu = cur.fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found")
        cur.execute(
            """
            SELECT id, student_id, voice, domain, level, tag, note, logged_date
            FROM hpc_micro_logs
            WHERE student_id = %s
            ORDER BY id DESC LIMIT 100;
            """,
            (student_id,),
        )
        logs = cur.fetchall()
        s = sanitize_student_row(stu)
        return {
            "student_id": student_id,
            "parakh_voices": s["parakh_voices"],
            "micro_logs": logs,
        }
    finally:
        cur.close()
        conn.close()


@app.put("/api/v1/students/{student_id}/parakh")
def update_student_parakh(student_id: int, payload: ParakhUpdate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM students WHERE id = %s;", (student_id,))
        stu = cur.fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found")
        current = sanitize_student_row(stu)["parakh_voices"]
        data = fields_set(payload)
        if "stage" in data and data["stage"]:
            current["stage"] = clean_text(data["stage"], 30).upper()
        for k in ("self_reflection", "peer_feedback", "parent_input"):
            if k in data and data[k] is not None:
                current[k] = str(data[k]).strip()[:1200]
        if "domains" in data and isinstance(data["domains"], dict):
            current["domains"] = {**current.get("domains", {}), **data["domains"]}
        cur.execute(
            "UPDATE students SET parakh_voices = %s WHERE id = %s RETURNING *;",
            (Json(current), student_id),
        )
        updated = cur.fetchone()
        record_activity_log(
            cur, updated["school_id"], session, "UPDATE", "Progress Card (HPC)",
            f"Updated 4-Voice PARAKH HPC for {updated['full_name']} (Roll #{updated['roll_no']}, Class {updated['grade']})",
            grade=updated["grade"], target_name=updated["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return sanitize_student_row(updated)
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/students/{student_id}/micro-logs")
def add_hpc_micro_log(student_id: int, payload: MicroLogCreate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    tag = clean_text(payload.tag, 100)
    if not tag:
        raise HTTPException(status_code=400, detail="Observation tag is required")
    voice = (payload.voice or "TEACHER").strip().upper()
    if voice not in ("TEACHER", "STUDENT", "PEER", "PARENT"):
        voice = "TEACHER"
    domain = clean_text(payload.domain or "Cognitive", 60) or "Cognitive"
    level = clean_text(payload.level or "Proficient", 30) or "Proficient"
    note = (payload.note or "").strip()[:500]
    logged_date = clean_text(payload.logged_date, 20) or datetime.now().strftime("%Y-%m-%d")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, school_id, grade, full_name, roll_no FROM students WHERE id = %s;", (student_id,))
        stu = cur.fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found")
        cur.execute(
            """
            INSERT INTO hpc_micro_logs (student_id, school_id, grade, voice, domain, level, tag, note, logged_date)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id, student_id, voice, domain, level, tag, note, logged_date;
            """,
            (student_id, stu["school_id"], stu["grade"], voice, domain, level, tag, note, logged_date),
        )
        row = cur.fetchone()
        record_activity_log(
            cur, stu["school_id"], session, "ADD", "Progress Card (HPC)",
            f"Logged HPC micro-observation '{tag}' ({domain} • {level}) for {stu['full_name']} (Roll #{stu['roll_no']}, Class {stu['grade']})",
            grade=stu["grade"], target_name=stu["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return row
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/micro-logs/{log_id}")
def delete_hpc_micro_log(log_id: int, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("DELETE FROM hpc_micro_logs WHERE id = %s RETURNING id, school_id, grade, tag, student_id;", (log_id,))
        deleted = cur.fetchone()
        if not deleted:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Micro-log not found")
        record_activity_log(
            cur, deleted["school_id"], session, "DELETE", "Progress Card (HPC)",
            f"Deleted HPC micro-observation '{deleted['tag']}' in Class {deleted['grade']}",
            grade=deleted["grade"], target_name=deleted["tag"], actor_view=x_actor_view,
        )
        conn.commit()
        return {"deleted": True, "id": log_id}
    finally:
        cur.close()
        conn.close()


# ---------- Feature 2: Supportive Attendance Drop-Off Alerts ----------

@app.patch("/api/v1/students/{student_id}/photo")
def upload_student_passport_photo(
    student_id: int,
    payload: PhotoUploadPayload,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """Admin, Management, and Teacher can upload/replace a student's passport photo (viewable only in Student View)."""
    photo = validate_passport_photo(payload.photo_data)
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, school_id, full_name, roll_no, grade FROM students WHERE id = %s;", (student_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Student not found")
        enforce_school_scope(session, row["school_id"])
        cur.execute("UPDATE students SET photo_data = %s WHERE id = %s;", (photo, student_id))
        record_activity_log(
            cur, row["school_id"], session, "UPDATE" if photo else "DELETE", "Student Details",
            f"{'Uploaded' if photo else 'Removed'} passport photo for {row['full_name']} (Roll #{row['roll_no']}, Class {row['grade']})",
            grade=row["grade"], target_name=row["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return {"updated": True, "student_id": student_id, "has_photo": bool(photo)}
    finally:
        cur.close()
        conn.close()


class StudentAttendanceWhatsAppPayload(BaseModel):
    status: Optional[str] = None
    att_date: Optional[str] = ""
    custom_message: Optional[str] = ""


@app.post("/api/v1/students/{student_id}/attendance-whatsapp-alert")
def build_student_attendance_whatsapp_alert(
    student_id: int,
    payload: StudentAttendanceWhatsAppPayload,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """
    Strictly Admin, Management & Teacher only:
    Generates ready-to-send WhatsApp notification links for a student's parent(s) or guardian
    when the student is marked HALF-DAY or ABSENT, honoring DPDP WhatsApp consent.
    """
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM students WHERE id = %s;", (student_id,))
        stu_row = cur.fetchone()
        if not stu_row:
            raise HTTPException(status_code=404, detail="Student not found")
        enforce_school_scope(session, stu_row["school_id"])

        stu = sanitize_student_row(stu_row)
        eff_status = normalize_attendance_status(payload.status) if payload.status else str(stu.get("status") or "PRESENT").upper()
        if eff_status not in ("HALF-DAY", "ABSENT"):
            raise HTTPException(
                status_code=400,
                detail="WhatsApp attendance notifications are only sent when a student is marked HALF-DAY or ABSENT.",
            )

        consent_wa = bool((stu.get("dpdp_consent") or {}).get("whatsapp", True))
        if not consent_wa:
            raise HTTPException(
                status_code=403,
                detail=f"DPDP WhatsApp notification consent is turned OFF for {stu['full_name']}.",
            )

        ac = stu.get("alert_contacts") or {"target_type": "NONE", "recipients": []}
        recipients = ac.get("recipients") or []
        if not recipients:
            raise HTTPException(
                status_code=400,
                detail=f"No parent or guardian WhatsApp phone number is saved for {stu['full_name']} (Roll #{stu['roll_no']}).",
            )

        cur.execute("SELECT name, short_name FROM schools WHERE id = %s;", (stu["school_id"],))
        sc = cur.fetchone()
        school_name = (sc["short_name"] if sc else PRODUCT_NAME) or PRODUCT_NAME
        att_date = clean_text(payload.att_date, 20) or datetime.now().strftime("%Y-%m-%d")
        status_label = "HALF-DAY" if eff_status == "HALF-DAY" else "ABSENT"

        default_msg = (
            f"Dear Parent/Guardian, this is an attendance alert from *{school_name}* for "
            f"*{stu['full_name']}* (Roll #{stu['roll_no']}, Class {stu['grade']}). "
            f"Your ward has been marked *{status_label}* on *{att_date}*. "
            f"Please contact the class teacher if you have any update."
        )
        msg = (payload.custom_message or "").strip()[:1000] or default_msg

        dispatch_links = []
        for r in recipients:
            wa_ph = r.get("wa_phone") or ""
            if not wa_ph:
                continue
            dispatch_links.append({
                "role": r.get("role") or "PARENT",
                "label": r.get("label") or "Parent / Guardian",
                "name": r.get("name") or "Parent / Guardian",
                "phone": r.get("phone") or "",
                "wa_phone": wa_ph,
                "wa_url": f"https://wa.me/{wa_ph}?text={url_quote(msg)}",
            })

        if not dispatch_links:
            raise HTTPException(status_code=400, detail="No valid 10+ digit parent/guardian phone number found.")

        record_activity_log(
            cur, stu["school_id"], session, "ENTRY", "Attendance",
            f"Prepared WhatsApp {status_label} alert for {stu['full_name']} (Roll #{stu['roll_no']}, Class {stu['grade']}) to {len(dispatch_links)} parent/guardian contact(s)",
            grade=stu["grade"], target_name=stu["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return {
            "student_id": stu["id"],
            "full_name": stu["full_name"],
            "roll_no": stu["roll_no"],
            "grade": stu["grade"],
            "status": status_label,
            "att_date": att_date,
            "target_type": ac.get("target_type") or "PARENT",
            "message_text": msg,
            "recipients": dispatch_links,
        }
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/students/{student_id}/attendance-log")
def log_attendance_for_date(
    student_id: int,
    payload: AttendanceHistoryUpsert,
    _session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    att_date = clean_text(payload.att_date, 20)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", att_date):
        raise HTTPException(status_code=400, detail="Date must be in YYYY-MM-DD format")
    status = normalize_attendance_status(payload.status)
    today_iso = datetime.now().strftime("%Y-%m-%d")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, school_id, full_name, roll_no, grade FROM students WHERE id = %s;", (student_id,))
        stu = cur.fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found")
        cur.execute(
            """
            INSERT INTO attendance_history (student_id, school_id, att_date, status)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (student_id, att_date)
            DO UPDATE SET status = EXCLUDED.status
            RETURNING *;
            """,
            (student_id, stu["school_id"], att_date, status),
        )
        row = cur.fetchone()
        if att_date == today_iso:
            cur.execute("UPDATE students SET status = %s WHERE id = %s;", (status, student_id))
        record_activity_log(
            cur, stu["school_id"], _session, "ENTRY", "Attendance",
            f"Logged attendance for {stu['full_name']} (Roll #{stu['roll_no']}, Class {stu['grade']}) as {status} on {att_date}",
            grade=stu["grade"], target_name=stu["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return row
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/attendance/import-template.csv")
def download_attendance_import_template(
    school_id: Optional[int] = None,
    grade: str = "5-A",
    month: Optional[str] = None,
    template_format: str = "matrix",
    session: dict = Depends(require_roles("admin", "management", "teacher")),
):
    """Download a pre-filled class attendance CSV template (matrix: dates as columns, or rows: row-per-date)."""
    scoped_sid = enforce_school_scope(session, school_id)
    clean_grade = clean_text(grade or "5-A", 40) or "5-A"
    fmt = (template_format or "matrix").strip().lower()
    if fmt not in ("matrix", "rows"):
        fmt = "matrix"

    today = datetime.now().date()
    date_list: list[str] = []
    if month and re.fullmatch(r"\d{4}-\d{2}", month.strip()):
        y, mo = map(int, month.strip().split("-"))
        cur_dt = datetime(y, mo, 1).date()
        next_m = datetime(y + (1 if mo == 12 else 0), (mo % 12) + 1, 1).date()
        end_dt = min(next_m - timedelta(days=1), today) if (y == today.year and mo == today.month) else (next_m - timedelta(days=1))
        while cur_dt <= end_dt:
            if cur_dt.weekday() != 6:  # Exclude Sundays
                date_list.append(cur_dt.isoformat())
            cur_dt += timedelta(days=1)
    if not date_list:
        # Default: last 6 working days (Mon-Sat) ending today
        probe = today
        while len(date_list) < 6:
            if probe.weekday() != 6:
                date_list.append(probe.isoformat())
            probe -= timedelta(days=1)
        date_list.reverse()

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        cur.execute(
            "SELECT id, roll_no, full_name, grade FROM students WHERE school_id = %s AND grade = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY roll_no ASC;",
            (sid, clean_grade),
        )
        students = cur.fetchall()

        hist_map: dict[tuple[int, str], str] = {}
        if students and date_list:
            stu_ids = [s["id"] for s in students]
            cur.execute(
                "SELECT student_id, att_date, status FROM attendance_history WHERE student_id = ANY(%s) AND att_date BETWEEN %s AND %s;",
                (stu_ids, date_list[0], date_list[-1]),
            )
            short_code = {"PRESENT": "P", "HALF-DAY": "H", "ABSENT": "A"}
            for h in cur.fetchall():
                hist_map[(h["student_id"], h["att_date"])] = short_code.get(str(h["status"] or "").upper(), "")

        buf = io.StringIO()
        buf.write("\ufeff")
        writer = csv.writer(buf)

        if fmt == "rows":
            writer.writerow(["roll_no", "full_name", "grade", "att_date", "status"])
            if students:
                sample_dates = date_list[-2:] if len(date_list) >= 2 else date_list
                for d_iso in sample_dates:
                    for stu in students:
                        existing_st = hist_map.get((stu["id"], d_iso), "P")
                        full_st = {"P": "PRESENT", "H": "HALF-DAY", "A": "ABSENT"}.get(existing_st, "PRESENT")
                        writer.writerow([stu["roll_no"], stu["full_name"], stu["grade"], d_iso, full_st])
            else:
                writer.writerow(["01", "Aarav Sharma", clean_grade, date_list[-1], "PRESENT"])
                writer.writerow(["02", "Ananya Gowda", clean_grade, date_list[-1], "ABSENT"])
        else:
            writer.writerow(["roll_no", "full_name", *date_list])
            if students:
                for stu in students:
                    writer.writerow([
                        stu["roll_no"],
                        stu["full_name"],
                        *[hist_map.get((stu["id"], d_iso), "") for d_iso in date_list],
                    ])
            else:
                writer.writerow(["01", "Aarav Sharma", *["P" for _ in date_list]])
                writer.writerow(["02", "Ananya Gowda", *(["P"] * max(0, len(date_list) - 1) + ["A"])])

        buf.seek(0)
        safe_grade = re.sub(r"[^A-Za-z0-9_-]+", "_", clean_grade)
        tag_m = month.strip() if (month and re.fullmatch(r"\d{4}-\d{2}", month.strip())) else "recent"
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f"attachment; filename=attendance_{fmt}_{safe_grade}_{tag_m}.csv"},
        )
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/attendance/bulk-import")
def bulk_import_student_attendance(
    payload: BulkAttendanceCsvImportPayload,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """
    Bulk import historical student attendance from CSV into attendance_history.
    Automatically supports both:
      1) Register Matrix format: roll_no, full_name, 2026-12-01, 2026-12-02, ...
      2) Row-per-Date format:    roll_no, full_name, [grade], att_date, status
    """
    scoped_sid = enforce_school_scope(session, payload.school_id)
    default_grade = clean_text(payload.grade or "5-A", 40) or "5-A"
    headers, rows = _parse_bulk_csv(payload.csv_text)

    date_col_aliases = ("att_date", "date", "attendance_date", "day")
    status_col_aliases = ("status", "attendance", "attendance_status", "mark")
    is_row_mode = any(h in date_col_aliases for h in headers) and any(h in status_col_aliases for h in headers)

    # For matrix mode, discover date columns from headers
    date_header_map: dict[str, str] = {}
    if not is_row_mode:
        meta_cols = {"roll_no", "roll", "roll_number", "rollno", "full_name", "student_name", "name", "grade", "class", "class_section"}
        for h in headers:
            if not h or h in meta_cols:
                continue
            parsed_d = _parse_csv_iso_date(h)
            if parsed_d:
                date_header_map[h] = parsed_d
        if not date_header_map:
            raise HTTPException(
                status_code=400,
                detail="No valid date columns found. Use Matrix format (e.g. roll_no, full_name, 2026-12-01, 2026-12-02) or Row-per-Date format (roll_no, att_date, status).",
            )

    today_iso = datetime.now().strftime("%Y-%m-%d")
    conn = get_conn()
    cur = conn.cursor()

    inserted_cnt = 0
    updated_cnt = 0
    skipped_cnt = 0
    errors = []
    touched_students = set()
    dates_covered = set()
    affected_grades = set()

    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        if sid is None:
            raise HTTPException(status_code=400, detail="School not found")

        cur.execute(
            "SELECT id, roll_no, full_name, grade FROM students WHERE school_id = %s AND COALESCE(erased, FALSE) = FALSE;",
            (sid,),
        )
        all_students = cur.fetchall()
        stu_by_grade_roll: dict[tuple[str, str], dict] = {}
        stu_by_grade_stripped: dict[tuple[str, str], dict] = {}
        for s in all_students:
            gk = str(s["grade"] or "").strip().lower()
            rk = str(s["roll_no"] or "").strip().lower()
            stu_by_grade_roll[(gk, rk)] = s
            rs = rk.lstrip("0") or "0"
            if (gk, rs) not in stu_by_grade_stripped:
                stu_by_grade_stripped[(gk, rs)] = s

        def _find_student(grade_lbl: str, roll_raw: str):
            gk = grade_lbl.strip().lower()
            rk = roll_raw.strip().lower()
            return stu_by_grade_roll.get((gk, rk)) or stu_by_grade_stripped.get((gk, rk.lstrip("0") or "0"))

        def _upsert_att(stu_row: dict, att_date_iso: str, att_status: str) -> str:
            cur.execute(
                "SELECT status FROM attendance_history WHERE student_id = %s AND att_date = %s LIMIT 1;",
                (stu_row["id"], att_date_iso),
            )
            ex = cur.fetchone()
            if ex:
                if not payload.overwrite_existing:
                    return "skipped"
                cur.execute(
                    "UPDATE attendance_history SET status = %s WHERE student_id = %s AND att_date = %s;",
                    (att_status, stu_row["id"], att_date_iso),
                )
                if att_date_iso == today_iso:
                    cur.execute("UPDATE students SET status = %s WHERE id = %s;", (att_status, stu_row["id"]))
                return "updated"
            cur.execute(
                "INSERT INTO attendance_history (student_id, school_id, att_date, status) VALUES (%s, %s, %s, %s);",
                (stu_row["id"], sid, att_date_iso, att_status),
            )
            if att_date_iso == today_iso:
                cur.execute("UPDATE students SET status = %s WHERE id = %s;", (att_status, stu_row["id"]))
            return "inserted"

        for row_num, r in rows:
            roll_raw = _pick_csv_val(r, ("roll_no", "roll", "roll_number", "rollno"))
            name_hint = _pick_csv_val(r, ("full_name", "student_name", "name"))
            row_grade = clean_text(_pick_csv_val(r, ("grade", "class", "class_section")) or default_grade, 40) or default_grade

            if not roll_raw:
                skipped_cnt += 1
                errors.append({"row": row_num, "identifier": name_hint or f"Row {row_num}", "error": "Missing roll_no"})
                continue

            stu = _find_student(row_grade, roll_raw)
            if not stu:
                skipped_cnt += 1
                errors.append({
                    "row": row_num,
                    "identifier": f"{row_grade} #{roll_raw}" + (f" ({name_hint})" if name_hint else ""),
                    "error": f"Student Roll #{roll_raw} not found in Class {row_grade}",
                })
                continue

            cur.execute("SAVEPOINT sp_att_import;")
            try:
                if is_row_mode:
                    raw_d = _pick_csv_val(r, date_col_aliases)
                    raw_s = _pick_csv_val(r, status_col_aliases)
                    att_iso = _parse_csv_iso_date(raw_d)
                    if not att_iso:
                        raise ValueError(f"Invalid date '{raw_d}' (use YYYY-MM-DD or DD/MM/YYYY)")
                    att_status = _parse_attendance_cell(raw_s)
                    if att_status is None:
                        skipped_cnt += 1
                        cur.execute("RELEASE SAVEPOINT sp_att_import;")
                        continue
                    outcome = _upsert_att(stu, att_iso, att_status)
                    if outcome == "inserted":
                        inserted_cnt += 1
                        touched_students.add(stu["id"])
                        dates_covered.add(att_iso)
                        affected_grades.add(stu["grade"])
                    elif outcome == "updated":
                        updated_cnt += 1
                        touched_students.add(stu["id"])
                        dates_covered.add(att_iso)
                        affected_grades.add(stu["grade"])
                    else:
                        skipped_cnt += 1
                else:
                    row_errors = []
                    row_ins = 0
                    row_upd = 0
                    row_skip = 0
                    row_dates = []
                    for col_key, att_iso in date_header_map.items():
                        raw_cell = (r.get(col_key) or "").strip()
                        try:
                            att_status = _parse_attendance_cell(raw_cell)
                        except ValueError as ve:
                            row_errors.append(f"{att_iso}: {ve}")
                            continue
                        if att_status is None:
                            continue
                        outcome = _upsert_att(stu, att_iso, att_status)
                        if outcome == "inserted":
                            row_ins += 1
                            row_dates.append(att_iso)
                        elif outcome == "updated":
                            row_upd += 1
                            row_dates.append(att_iso)
                        else:
                            row_skip += 1

                    if row_errors:
                        cur.execute("ROLLBACK TO SAVEPOINT sp_att_import;")
                        cur.execute("RELEASE SAVEPOINT sp_att_import;")
                        skipped_cnt += 1
                        errors.append({
                            "row": row_num,
                            "identifier": f"Roll #{stu['roll_no']} ({stu['full_name']})",
                            "error": "; ".join(row_errors[:5]),
                        })
                        continue

                    inserted_cnt += row_ins
                    updated_cnt += row_upd
                    skipped_cnt += row_skip
                    if row_ins or row_upd:
                        touched_students.add(stu["id"])
                        affected_grades.add(stu["grade"])
                        dates_covered.update(row_dates)

                cur.execute("RELEASE SAVEPOINT sp_att_import;")
            except Exception as exc:
                cur.execute("ROLLBACK TO SAVEPOINT sp_att_import;")
                cur.execute("RELEASE SAVEPOINT sp_att_import;")
                skipped_cnt += 1
                errors.append({
                    "row": row_num,
                    "identifier": f"Roll #{stu['roll_no']} ({stu['full_name']})",
                    "error": str(exc)[:180],
                })

        total_saved = inserted_cnt + updated_cnt
        sorted_dates = sorted(dates_covered)
        if total_saved > 0:
            date_span = f"{sorted_dates[0]} to {sorted_dates[-1]}" if len(sorted_dates) > 1 else (sorted_dates[0] if sorted_dates else "")
            grades_str = ", ".join(sorted(affected_grades))[:40]
            record_activity_log(
                cur, sid, session, "ENTRY", "Attendance",
                f"Bulk CSV attendance import ({date_span}): {total_saved} record(s) saved ({inserted_cnt} new, {updated_cnt} updated) across {len(touched_students)} student(s)",
                grade=grades_str,
                target_name=f"{len(touched_students)} Student(s)",
                actor_view=x_actor_view,
            )
        conn.commit()
        return {
            "format_detected": "rows" if is_row_mode else "matrix",
            "grade": default_grade,
            "total_rows": len(rows),
            "students_updated": len(touched_students),
            "records_saved": total_saved,
            "inserted": inserted_cnt,
            "updated": updated_cnt,
            "skipped": skipped_cnt,
            "date_count": len(sorted_dates),
            "date_range": f"{sorted_dates[0]} → {sorted_dates[-1]}" if len(sorted_dates) > 1 else (sorted_dates[0] if sorted_dates else "—"),
            "error_count": len(errors),
            "errors": errors[:100],
        }
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/attendance/reports")
def get_student_attendance_reports(
    school_id: Optional[int] = None,
    grade: Optional[str] = "ALL",
    month: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
):
    """Monthly or Custom Date Range attendance report for all students (Admin, Management, Teacher)."""
    school_id = enforce_school_scope(session, school_id)
    today = datetime.now().date()
    if start_date and end_date:
        s_dt = clean_text(start_date, 20)
        e_dt = clean_text(end_date, 20)
        if not (re.fullmatch(r"\d{4}-\d{2}-\d{2}", s_dt) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", e_dt)):
            raise HTTPException(status_code=400, detail="Dates must be in YYYY-MM-DD format")
        if s_dt > e_dt:
            s_dt, e_dt = e_dt, s_dt
    elif month and re.fullmatch(r"\d{4}-\d{2}", month.strip()):
        y, m = map(int, month.strip().split("-"))
        next_m = datetime(y + (1 if m == 12 else 0), (m % 12) + 1, 1).date()
        s_dt = f"{y:04d}-{m:02d}-01"
        e_dt = (next_m - timedelta(days=1)).isoformat()
    else:
        s_dt = today.replace(day=1).isoformat()
        e_dt = today.isoformat()

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        clauses = ["s.school_id = %s", "COALESCE(s.erased, FALSE) = FALSE"]
        params = [s_dt, e_dt, sid]
        if grade and grade.strip() and grade.strip().upper() != "ALL":
            clauses.append("s.grade = %s")
            params.append(grade.strip())

        cur.execute(
            f"""
            SELECT
                s.id AS student_id, s.roll_no, s.full_name, s.grade AS class_section,
                COUNT(h.id) AS total_days,
                COALESCE(SUM(CASE WHEN UPPER(h.status) = 'PRESENT' THEN 1 ELSE 0 END), 0) AS present_days,
                COALESCE(SUM(CASE WHEN UPPER(h.status) = 'HALF-DAY' THEN 1 ELSE 0 END), 0) AS half_days,
                COALESCE(SUM(CASE WHEN UPPER(h.status) = 'ABSENT' THEN 1 ELSE 0 END), 0) AS absent_days
            FROM students s
            LEFT JOIN attendance_history h
              ON h.student_id = s.id AND h.att_date BETWEEN %s AND %s
            WHERE {' AND '.join(clauses)}
            GROUP BY s.id, s.roll_no, s.full_name, s.grade
            ORDER BY s.grade ASC, s.roll_no ASC;
            """,
            tuple(params),
        )
        records = []
        for r in cur.fetchall():
            d = dict(r)
            tot = int(d["total_days"] or 0)
            p_d = int(d["present_days"] or 0)
            h_d = int(d["half_days"] or 0)
            a_d = int(d["absent_days"] or 0)
            eff = p_d + 0.5 * h_d
            d["total_days"] = tot
            d["present_days"] = p_d
            d["half_days"] = h_d
            d["absent_days"] = a_d
            d["attendance_pct"] = round((eff / tot) * 100, 1) if tot > 0 else 0.0
            records.append(d)
        return {
            "start_date": s_dt,
            "end_date": e_dt,
            "grade_filter": (grade or "ALL").strip(),
            "total_students": len(records),
            "records": records,
        }
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/attendance/dropoff-alerts")
def get_attendance_dropoff_alerts(
    school_id: Optional[int] = None,
    grade: str = "5-A",
    session: Optional[dict] = Depends(get_optional_session),
):
    """
    Supportive parent check-in trigger (non-punitive):
    Flags students with >= 3 consecutive absences OR < 75% recorded attendance rate.
    """
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        stu_scope_id, live_grade = get_student_scope(cur, session)
        clean_grade = live_grade if live_grade else grade.strip()
        if stu_scope_id is not None:
            cur.execute(
                "SELECT * FROM students WHERE id = %s AND COALESCE(erased, FALSE) = FALSE;",
                (stu_scope_id,),
            )
        else:
            cur.execute(
                "SELECT * FROM students WHERE school_id = %s AND grade = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY roll_no ASC;",
                (sid, clean_grade),
            )
        students = cur.fetchall()
        alerts = []
        for stu in students:
            cur.execute(
                """
                SELECT att_date, status FROM attendance_history
                WHERE student_id = %s
                ORDER BY att_date DESC LIMIT 30;
                """,
                (stu["id"],),
            )
            hist = cur.fetchall()
            streak = 0
            for h in hist:
                if (h["status"] or "").upper() == "ABSENT":
                    streak += 1
                else:
                    break
            total_days = len(hist)
            present_days = sum(1 for h in hist if (h["status"] or "").upper() in ("PRESENT", "HALF-DAY"))
            rate = round((present_days / total_days) * 100, 1) if total_days > 0 else (0.0 if (stu.get("status") or "").upper() == "ABSENT" else 100.0)

            reasons = []
            if streak >= 3:
                reasons.append(f"{streak} consecutive days absent")
            if total_days >= 3 and rate < 75.0:
                reasons.append(f"{rate}% attendance ({present_days}/{total_days} recorded days)")

            if reasons:
                s = sanitize_student_row(stu)
                alerts.append({
                    "student_id": s["id"],
                    "roll_no": s["roll_no"],
                    "full_name": s["full_name"],
                    "grade": s["grade"],
                    "consecutive_absences": streak,
                    "attendance_rate": rate,
                    "recorded_days": total_days,
                    "reasons": reasons,
                    "alert_contacts": s["alert_contacts"],
                    "whatsapp_consent": s["dpdp_consent"].get("whatsapp", True),
                })
        return {
            "grade": grade.strip(),
            "alert_count": len(alerts),
            "alerts": alerts,
        }
    finally:
        cur.close()
        conn.close()


# ---------- Feature 4: 1-Click Official Certificates with QR Verification ----------

ALLOWED_CERT_TYPES = ("TC", "BONAFIDE", "STUDY", "FEE_CLEARANCE")


@app.get("/api/v1/certificates")
def list_certificates(
    school_id: Optional[int] = None,
    grade: Optional[str] = None,
    session: Optional[dict] = Depends(get_optional_session),
):
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        stu_scope_id, _ = get_student_scope(cur, session)
        if stu_scope_id is not None:
            cur.execute(
                "SELECT * FROM certificates WHERE school_id = %s AND student_id = %s ORDER BY id DESC LIMIT 100;",
                (sid, stu_scope_id),
            )
        elif grade and grade.strip():
            cur.execute(
                "SELECT * FROM certificates WHERE school_id = %s AND grade = %s ORDER BY id DESC LIMIT 100;",
                (sid, grade.strip()),
            )
        else:
            cur.execute(
                "SELECT * FROM certificates WHERE school_id = %s ORDER BY id DESC LIMIT 100;",
                (sid,),
            )
        return cur.fetchall()
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/certificates")
def issue_certificate(payload: CertificateCreate, session: dict = Depends(require_roles("admin", "management"))):
    payload.school_id = enforce_school_scope(session, payload.school_id)
    cert_type = (payload.cert_type or "BONAFIDE").strip().upper()
    if cert_type not in ALLOWED_CERT_TYPES:
        raise HTTPException(status_code=400, detail="Invalid certificate type")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM students WHERE id = %s;", (payload.student_id,))
        stu_row = cur.fetchone()
        if not stu_row:
            raise HTTPException(status_code=404, detail="Student not found")
        stu = sanitize_student_row(stu_row)
        sid = payload.school_id if payload.school_id is not None else stu["school_id"]
        cur.execute("SELECT * FROM schools WHERE id = %s;", (sid,))
        school = cur.fetchone()
        if not school:
            raise HTTPException(status_code=404, detail="School not found")

        today_iso = datetime.now().strftime("%Y-%m-%d")
        yr = datetime.now().strftime("%Y")
        cur.execute("SELECT COUNT(*) AS cnt FROM certificates WHERE school_id = %s;", (sid,))
        seq = (cur.fetchone()["cnt"] or 0) + 1
        code_map = {"TC": "TC", "BONAFIDE": "BF", "STUDY": "SC", "FEE_CLEARANCE": "FC"}
        serial_no = f"SL-{code_map[cert_type]}-{yr}-{seq:04d}-{stu['id']}"

        address_parts = [stu.get("address_line1"), stu.get("address_line2"), stu.get("city"), stu.get("state")]
        addr = ", ".join([p for p in address_parts if p])
        if stu.get("pincode"):
            addr = f"{addr} - {stu['pincode']}" if addr else stu["pincode"]

        cert_payload = {
            "school_name": school["name"],
            "school_udise": school["udise"],
            "school_address": school.get("address") or "",
            "admission_date": stu.get("admission_date") or "",
            "dob": stu.get("dob") or "",
            "father_name": stu.get("father_name") or "",
            "mother_name": stu.get("mother_name") or "",
            "guardian_name": stu.get("guardian_name") or "",
            "address": addr,
            "fee_status": (stu.get("fee") or {}).get("status", "PENDING") if isinstance(stu.get("fee"), dict) else "PENDING",
            "purpose": clean_text(payload.purpose, 200),
            "conduct": clean_text(payload.conduct or "Good", 60),
            "leaving_reason": clean_text(payload.leaving_reason, 200),
        }

        cur.execute(
            """
            INSERT INTO certificates (serial_no, school_id, student_id, cert_type, student_name, roll_no, grade, issued_date, payload, status)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'VALID')
            RETURNING *;
            """,
            (serial_no, sid, stu["id"], cert_type, stu["full_name"], stu["roll_no"], stu["grade"], today_iso, Json(cert_payload)),
        )
        created = cur.fetchone()
        conn.commit()
        return created
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/certificates/verify/{serial_no}")
def verify_certificate(serial_no: str):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM certificates WHERE UPPER(serial_no) = UPPER(%s);", (serial_no.strip(),))
        cert = cur.fetchone()
        if not cert:
            return {"valid": False, "serial_no": serial_no.strip(), "detail": "Certificate serial number not found"}
        return {
            "valid": cert["status"] == "VALID",
            "serial_no": cert["serial_no"],
            "cert_type": cert["cert_type"],
            "student_name": cert["student_name"],
            "grade": cert["grade"],
            "issued_date": cert["issued_date"],
            "status": cert["status"],
            "school_name": (cert.get("payload") or {}).get("school_name", ""),
            "school_udise": (cert.get("payload") or {}).get("school_udise", ""),
        }
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/certificates/{cert_id}")
def delete_certificate(cert_id: int, _session: dict = Depends(require_roles("admin", "management"))):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("DELETE FROM certificates WHERE id = %s RETURNING id;", (cert_id,))
        deleted = cur.fetchone()
        if not deleted:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Certificate not found")
        conn.commit()
        return {"deleted": True, "id": cert_id}
    finally:
        cur.close()
        conn.close()


# ---------- Feature 5: UDISE+ & State-Portal Pre-Flight Validator ----------

@app.get("/api/v1/export/udise/validate")
def validate_udise_preflight(
    school_id: Optional[int] = None,
    grade: Optional[str] = None,
    session: dict = Depends(require_roles("admin", "management")),
):
    """STRICTLY ADMIN & MANAGEMENT ONLY: UDISE+ & State-Portal Pre-Flight Validator."""
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        if grade and grade.strip():
            cur.execute(
                "SELECT * FROM students WHERE school_id = %s AND grade = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY roll_no ASC;",
                (sid, grade.strip()),
            )
        else:
            cur.execute(
                "SELECT * FROM students WHERE school_id = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY grade ASC, roll_no ASC;",
                (sid,),
            )
        rows = [sanitize_student_row(r) for r in cur.fetchall()]
        issues = []
        ready_count = 0
        for s in rows:
            missing = []
            if not (s.get("admission_date") or "").strip():
                missing.append("Admission Date")
            dob = (s.get("dob") or "").strip()
            if not re.fullmatch(r"\d{8}", dob):
                missing.append("DOB (DDMMYYYY)")
            if not (s.get("address_line1") or "").strip():
                missing.append("Address Line 1")
            if not (s.get("city") or "").strip() or not (s.get("state") or "").strip():
                missing.append("City / State")
            if not re.fullmatch(r"\d{6}", (s.get("pincode") or "").strip()):
                missing.append("6-Digit Pincode")
            if not any((s.get(k) or "").strip() for k in ("father_name", "mother_name", "guardian_name")):
                missing.append("Parent / Guardian Name")
            if not s["alert_contacts"]["recipients"]:
                missing.append("Parent / Guardian Phone")
            if not (s.get("dpdp_consent") or {}).get("consented_on"):
                missing.append("DPDP Parental Consent Date")

            if missing:
                issues.append({
                    "student_id": s["id"],
                    "roll_no": s["roll_no"],
                    "full_name": s["full_name"],
                    "grade": s["grade"],
                    "missing_fields": missing,
                })
            else:
                ready_count += 1

        total = len(rows)
        return {
            "total_students": total,
            "ready_count": ready_count,
            "issue_count": len(issues),
            "readiness_pct": round((ready_count / total) * 100) if total else 100,
            "issues": issues,
        }
    finally:
        cur.close()
        conn.close()


# ---------- Feature 6: 1-Tap PTM Slot Scheduler via WhatsApp ----------

def _add_minutes(hhmm: str, mins: int) -> str:
    try:
        parts = hhmm.strip().split(":")
        total = int(parts[0]) * 60 + int(parts[1]) + mins
    except Exception:
        total = 10 * 60 + mins
    total %= 24 * 60
    return f"{total // 60:02d}:{total % 60:02d}"


@app.get("/api/v1/ptm-slots")
def list_ptm_slots(
    school_id: Optional[int] = None,
    grade: str = "5-A",
    ptm_date: Optional[str] = None,
    session: Optional[dict] = Depends(get_optional_session),
):
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        stu_scope_id, live_grade = get_student_scope(cur, session)
        clean_grade = live_grade if live_grade else grade.strip()
        if stu_scope_id is not None:
            if ptm_date and ptm_date.strip():
                cur.execute(
                    """
                    SELECT p.*, s.roll_no, s.full_name
                    FROM ptm_slots p
                    JOIN students s ON s.id = p.student_id
                    WHERE p.school_id = %s AND p.grade = %s AND p.student_id = %s AND p.ptm_date = %s
                    ORDER BY p.start_time ASC;
                    """,
                    (sid, clean_grade, stu_scope_id, ptm_date.strip()),
                )
            else:
                cur.execute(
                    """
                    SELECT p.*, s.roll_no, s.full_name
                    FROM ptm_slots p
                    JOIN students s ON s.id = p.student_id
                    WHERE p.school_id = %s AND p.grade = %s AND p.student_id = %s
                    ORDER BY p.ptm_date DESC, p.start_time ASC;
                    """,
                    (sid, clean_grade, stu_scope_id),
                )
        elif ptm_date and ptm_date.strip():
            cur.execute(
                """
                SELECT p.*, s.roll_no, s.full_name
                FROM ptm_slots p
                JOIN students s ON s.id = p.student_id
                WHERE p.school_id = %s AND p.grade = %s AND p.ptm_date = %s
                ORDER BY p.start_time ASC, s.roll_no ASC;
                """,
                (sid, clean_grade, ptm_date.strip()),
            )
        else:
            cur.execute(
                """
                SELECT p.*, s.roll_no, s.full_name
                FROM ptm_slots p
                JOIN students s ON s.id = p.student_id
                WHERE p.school_id = %s AND p.grade = %s
                ORDER BY p.ptm_date DESC, p.start_time ASC, s.roll_no ASC;
                """,
                (sid, clean_grade),
            )
        return cur.fetchall()
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/ptm-slots/generate")
def generate_ptm_slots(payload: PtmGenerateRequest, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    ptm_date = clean_text(payload.ptm_date, 20)
    if not ptm_date:
        raise HTTPException(status_code=400, detail="PTM date is required")
    duration = max(5, min(60, int(payload.duration_mins or 10)))
    start_time = clean_text(payload.start_time or "10:00", 10)
    room = clean_text(payload.room or f"Room {payload.grade}", 60)
    grade = clean_text(payload.grade or "5-A", 40)

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = payload.school_id if payload.school_id is not None else default_school_id(cur)
        cur.execute(
            "SELECT id, roll_no, full_name FROM students WHERE school_id = %s AND grade = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY roll_no ASC;",
            (sid, grade),
        )
        students = cur.fetchall()
        cur.execute(
            "DELETE FROM ptm_slots WHERE school_id = %s AND grade = %s AND ptm_date = %s;",
            (sid, grade, ptm_date),
        )
        created = []
        for idx, stu in enumerate(students):
            st = _add_minutes(start_time, idx * duration)
            et = _add_minutes(start_time, (idx + 1) * duration)
            cur.execute(
                """
                INSERT INTO ptm_slots (school_id, grade, student_id, ptm_date, start_time, end_time, room, status)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'SCHEDULED')
                RETURNING *;
                """,
                (sid, grade, stu["id"], ptm_date, st, et, room),
            )
            slot = dict(cur.fetchone())
            slot["roll_no"] = stu["roll_no"]
            slot["full_name"] = stu["full_name"]
            created.append(slot)
        record_activity_log(
            cur, sid, session, "ADD", "PTM Scheduler",
            f"Generated {len(created)} PTM slot(s) for Class {grade} on {ptm_date} starting {start_time}",
            grade=grade, target_name=f"PTM {ptm_date}", actor_view=x_actor_view,
        )
        conn.commit()
        return created
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/ptm-slots/{slot_id}")
def update_ptm_slot(slot_id: int, payload: PtmSlotUpdate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    data = fields_set(payload)
    sets, values = [], []
    if "start_time" in data and data["start_time"]:
        sets.append("start_time = %s")
        values.append(clean_text(data["start_time"], 20))
    if "end_time" in data and data["end_time"]:
        sets.append("end_time = %s")
        values.append(clean_text(data["end_time"], 20))
    if "room" in data and data["room"] is not None:
        sets.append("room = %s")
        values.append(clean_text(data["room"], 60))
    if "status" in data and data["status"]:
        st = data["status"].strip().upper()
        if st in ("SCHEDULED", "SENT", "CONFIRMED", "COMPLETED"):
            sets.append("status = %s")
            values.append(st)
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            f"UPDATE ptm_slots SET {', '.join(sets)} WHERE id = %s RETURNING *;",
            (*values, slot_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="PTM slot not found")
        record_activity_log(
            cur, updated["school_id"], session, "UPDATE", "PTM Scheduler",
            f"Updated PTM slot ({updated['start_time']}-{updated['end_time']}, status: {updated['status']}) in Class {updated['grade']}",
            grade=updated["grade"], target_name=f"PTM Slot #{slot_id}", actor_view=x_actor_view,
        )
        conn.commit()
        return updated
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/ptm-slots")
def clear_ptm_slots(school_id: Optional[int] = None, grade: str = "5-A", ptm_date: Optional[str] = None, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        if ptm_date and ptm_date.strip():
            cur.execute(
                "DELETE FROM ptm_slots WHERE school_id = %s AND grade = %s AND ptm_date = %s;",
                (sid, grade.strip(), ptm_date.strip()),
            )
        else:
            cur.execute(
                "DELETE FROM ptm_slots WHERE school_id = %s AND grade = %s;",
                (sid, grade.strip()),
            )
        record_activity_log(
            cur, sid, session, "DELETE", "PTM Scheduler",
            f"Cleared PTM slots for Class {grade.strip()}{' on ' + ptm_date.strip() if ptm_date and ptm_date.strip() else ''}",
            grade=grade.strip(), target_name=f"Class {grade.strip()} PTM", actor_view=x_actor_view,
        )
        conn.commit()
        return {"cleared": True}
    finally:
        cur.close()
        conn.close()


# ---------- Feature 7: DPDP Act 2023 Consent & Erasure Vault ----------

@app.patch("/api/v1/students/{student_id}/dpdp-consent")
def update_dpdp_consent(
    student_id: int,
    payload: DpdpConsentUpdate,
    session: dict = Depends(require_roles("admin", "management")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """STRICTLY ADMIN & MANAGEMENT ONLY: Update DPDP Act 2023 verifiable parental consent."""
    consent_obj = {
        "academic": bool(payload.academic),
        "whatsapp": bool(payload.whatsapp),
        "photos": bool(payload.photos),
        "guardian_name": clean_text(payload.guardian_name, 120),
        "consented_on": clean_text(payload.consented_on, 20) or datetime.now().strftime("%Y-%m-%d"),
    }
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id FROM students WHERE id = %s;", (student_id,))
        existing = cur.fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Student not found")
        enforce_school_scope(session, existing["school_id"])
        cur.execute(
            "UPDATE students SET dpdp_consent = %s WHERE id = %s RETURNING *;",
            (Json(consent_obj), student_id),
        )
        updated = cur.fetchone()
        summary = (
            f"Updated DPDP consent for {updated['full_name']} (Roll {updated['roll_no']}): "
            f"Academic={'ON' if consent_obj['academic'] else 'OFF'}, "
            f"WhatsApp={'ON' if consent_obj['whatsapp'] else 'OFF'}, "
            f"Photos={'ON' if consent_obj['photos'] else 'OFF'}"
        )
        cur.execute(
            "INSERT INTO dpdp_audit_logs (school_id, student_id, action, actor, summary) VALUES (%s, %s, 'CONSENT_UPDATED', %s, %s);",
            (updated["school_id"], student_id, consent_obj["guardian_name"] or "School Management", summary),
        )
        record_activity_log(
            cur, updated["school_id"], session, "UPDATE", "DPDP Consent",
            summary, grade=updated["grade"], target_name=updated["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return sanitize_student_row(updated)
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/students/{student_id}/dpdp-erase")
def erase_student_personal_data(student_id: int, payload: DpdpEraseRequest, _session: dict = Depends(require_roles("admin", "management"))):
    """
    DPDP Act 2023 Right-to-Erasure workflow:
    Purges personal contact & identity fields upon graduation/withdrawal while preserving
    anonymized statutory attendance/grade aggregates for school audits.
    """
    now_iso = datetime.now().strftime("%Y-%m-%d %H:%M")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM students WHERE id = %s;", (student_id,))
        stu = cur.fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found")
        enforce_school_scope(_session, stu["school_id"])
        anon_name = f"Withdrawn Student #{stu['roll_no']}"
        erased_consent = {
            "academic": False,
            "whatsapp": False,
            "photos": False,
            "guardian_name": "",
            "consented_on": "",
        }
        cur.execute(
            """
            UPDATE students SET
                full_name = %s,
                parent_name = NULL,
                parent_phone = '',
                dob = '',
                address_line1 = '',
                address_line2 = '',
                city = '',
                state = '',
                pincode = '',
                father_name = '',
                father_phone = '',
                father_occupation = '',
                mother_name = '',
                mother_phone = '',
                mother_occupation = '',
                guardian_name = '',
                guardian_relation = '',
                guardian_phone = '',
                commute_mode = '',
                commute_details = '',
                dpdp_consent = %s,
                erased = TRUE,
                erased_at = %s
            WHERE id = %s
            RETURNING *;
            """,
            (anon_name, Json(erased_consent), now_iso, student_id),
        )
        updated = cur.fetchone()
        reason = clean_text(payload.reason or "DPDP Right to Erasure", 200)
        actor = clean_text(payload.actor or "School Management", 80)
        summary = f"DPDP Erasure completed for Roll {stu['roll_no']} (Class {stu['grade']}): {reason}"
        cur.execute(
            "INSERT INTO dpdp_audit_logs (school_id, student_id, action, actor, summary) VALUES (%s, %s, 'DATA_ERASED', %s, %s);",
            (stu["school_id"], student_id, actor, summary),
        )
        conn.commit()
        return sanitize_student_row(updated)
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/dpdp/audit")
def list_dpdp_audit_logs(
    school_id: Optional[int] = None,
    session: dict = Depends(require_roles("admin", "management")),
):
    """STRICTLY ADMIN & MANAGEMENT ONLY: View DPDP Consent & Erasure audit trail."""
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        cur.execute(
            "SELECT id, school_id, student_id, action, actor, summary, TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS created_at "
            "FROM dpdp_audit_logs WHERE school_id = %s ORDER BY id DESC LIMIT 100;",
            (sid,),
        )
        return cur.fetchall()
    finally:
        cur.close()
        conn.close()


# ---------- Management Details CRUD (Strictly Admin & Management Only) ----------

@app.get("/api/v1/management-details")
def list_management_details(
    school_id: Optional[int] = None,
    view: str = "management",
    session: dict = Depends(require_roles("admin", "management")),
):
    school_id = enforce_school_scope(session, school_id)
    effective_view = resolve_effective_view(view, session)
    if effective_view != "management":
        return []
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        cur.execute("SELECT * FROM schools WHERE id = %s;", (sid,))
        sc_row = dict(cur.fetchone() or {})
        cur.execute("SELECT * FROM management_members WHERE school_id = %s ORDER BY id ASC;", (sid,))
        out = []
        for r in cur.fetchall():
            d = dict(r)
            raw_photo = (d.get("photo_data") or "").strip()
            d["has_photo"] = bool(raw_photo)
            cur.execute("SELECT username FROM auth_users WHERE role = 'management' AND school_id = %s AND subject_id = %s LIMIT 1;", (sid, d["id"]))
            au = cur.fetchone()
            d["login_username"] = (au["username"] if au and au.get("username") else build_domain_username(d.get("email") or d.get("emp_code") or d["full_name"], sc_row, f"mgmt{d['id']}"))
            out.append(d)
        return out
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/management-details")
def create_management_member(
    payload: ManagementMemberCreate,
    session: dict = Depends(require_roles("admin", "management")),
):
    sid = enforce_school_scope(session, payload.school_id)
    full_name = clean_text(payload.full_name, 120)
    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Full name is required")
    dob = validate_dob_ddmmyyyy(payload.dob)
    photo = validate_passport_photo(payload.photo_data)
    conn = get_conn()
    cur = conn.cursor()
    try:
        if sid is None:
            sid = default_school_id(cur)
        emp_code = clean_text(payload.emp_code, 25)
        if not emp_code:
            cur.execute("SELECT COUNT(*) AS cnt FROM management_members WHERE school_id = %s;", (sid,))
            emp_code = f"M-{(cur.fetchone()['cnt'] or 0) + 1:02d}"
        cur.execute(
            """
            INSERT INTO management_members (
                school_id, emp_code, full_name, designation, email, phone, alt_phone,
                education, experience_years, joining_date, dob, address, emergency_contact, photo_data
            )
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            RETURNING *;
            """,
            (
                sid, emp_code, full_name,
                clean_text(payload.designation or "Principal", 80),
                clean_text(payload.email, 140), clean_phone(payload.phone), clean_phone(payload.alt_phone),
                clean_text(payload.education, 160), clean_text(payload.experience_years, 30),
                clean_text(payload.joining_date, 20), dob, (payload.address or "").strip()[:500],
                clean_text(payload.emergency_contact, 120), photo,
            ),
        )
        row = dict(cur.fetchone())
        cur.execute("SELECT * FROM schools WHERE id = %s;", (sid,))
        sc_row = cur.fetchone()
        if sc_row:
            row["login_username"] = sync_management_auth_user(cur, row, dict(sc_row))
        conn.commit()
        return row
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/management-details/{member_id}")
def update_management_member(
    member_id: int,
    payload: ManagementMemberUpdate,
    session: dict = Depends(require_roles("admin", "management")),
):
    data = fields_set(payload)
    sets, values = [], []
    text_cols = {
        "emp_code": 25, "full_name": 120, "designation": 80, "email": 140,
        "education": 160, "experience_years": 30, "joining_date": 20, "emergency_contact": 120,
    }
    for col, lim in text_cols.items():
        if col in data and data[col] is not None:
            val = clean_text(data[col], lim)
            if col == "full_name" and len(val) < 2:
                raise HTTPException(status_code=400, detail="Full name is required")
            sets.append(f"{col} = %s")
            values.append(val)
    for pcol in ("phone", "alt_phone"):
        if pcol in data and data[pcol] is not None:
            sets.append(f"{pcol} = %s")
            values.append(clean_phone(data[pcol]))
    if "dob" in data and data["dob"] is not None:
        sets.append("dob = %s")
        values.append(validate_dob_ddmmyyyy(data["dob"]))
    if "address" in data and data["address"] is not None:
        sets.append("address = %s")
        values.append(str(data["address"]).strip()[:500])
    if "photo_data" in data and data["photo_data"] is not None:
        sets.append("photo_data = %s")
        values.append(validate_passport_photo(data["photo_data"]))
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id FROM management_members WHERE id = %s;", (member_id,))
        existing = cur.fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Management record not found")
        enforce_school_scope(session, existing["school_id"])
        cur.execute(
            f"UPDATE management_members SET {', '.join(sets)} WHERE id = %s RETURNING *;",
            (*values, member_id),
        )
        updated = dict(cur.fetchone())
        cur.execute("SELECT id FROM management_members WHERE school_id = %s ORDER BY id ASC LIMIT 1;", (updated["school_id"],))
        first_mg = cur.fetchone()
        if first_mg and first_mg["id"] == updated["id"]:
            cur.execute(
                "UPDATE auth_sessions SET display_name = %s WHERE role = 'management' AND school_id = %s;",
                (updated["full_name"], updated["school_id"]),
            )
            cur.execute(
                "UPDATE auth_users SET display_name = %s WHERE role = 'management' AND school_id = %s AND subject_id = %s;",
                (updated["full_name"], updated["school_id"], updated["id"]),
            )
        cur.execute("SELECT * FROM schools WHERE id = %s;", (updated["school_id"],))
        sc_row = cur.fetchone()
        if sc_row:
            updated["login_username"] = sync_management_auth_user(cur, updated, dict(sc_row))
        conn.commit()
        return updated
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/management-details/{member_id}/photo")
def upload_management_passport_photo(
    member_id: int,
    payload: PhotoUploadPayload,
    session: dict = Depends(require_roles("admin", "management")),
):
    photo = validate_passport_photo(payload.photo_data)
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id FROM management_members WHERE id = %s;", (member_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Management record not found")
        enforce_school_scope(session, row["school_id"])
        cur.execute("UPDATE management_members SET photo_data = %s WHERE id = %s RETURNING *;", (photo, member_id))
        updated = dict(cur.fetchone())
        conn.commit()
        return updated
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/management-details/{member_id}")
def delete_management_member(
    member_id: int,
    session: dict = Depends(require_roles("admin", "management")),
):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id FROM management_members WHERE id = %s;", (member_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Management record not found")
        enforce_school_scope(session, row["school_id"])
        cur.execute(
            "DELETE FROM auth_sessions WHERE role = 'management' AND subject_id = %s AND token != %s;",
            (member_id, session.get("token") or ""),
        )
        cur.execute("DELETE FROM auth_users WHERE role = 'management' AND subject_id = %s;", (member_id,))
        cur.execute("DELETE FROM management_members WHERE id = %s;", (member_id,))
        conn.commit()
        return {"deleted": True, "id": member_id}
    finally:
        cur.close()
        conn.close()


# ---------- Management: Teacher Details, Photo Upload & Daily Attendance ----------

@app.get("/api/v1/teachers")
def list_teachers(
    school_id: Optional[int] = None,
    att_date: Optional[str] = None,
    view: str = "management",
    session: Optional[dict] = Depends(get_optional_session),
):
    """Return teachers with extended profile & attendance. Passport photo is returned ONLY in Teacher View."""
    school_id = enforce_school_scope(session, school_id)
    effective_view = resolve_effective_view(view, session)
    allow_teacher_photo = (effective_view == "teacher")
    target_date = clean_text(att_date, 20) or datetime.now().strftime("%Y-%m-%d")
    today_iso = datetime.now().strftime("%Y-%m-%d")
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        if session and session.get("role") == "teacher":
            my_tid = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
            if my_tid:
                cur.execute(
                    "SELECT * FROM teachers WHERE school_id = %s AND id = %s LIMIT 1;",
                    (sid, int(my_tid)),
                )
                teachers = cur.fetchall()
            else:
                teachers = []
        elif effective_view == "teacher":
            cur.execute(
                "SELECT * FROM teachers WHERE school_id = %s ORDER BY emp_code ASC, id ASC LIMIT 1;",
                (sid,),
            )
            teachers = cur.fetchall()
        else:
            cur.execute(
                "SELECT * FROM teachers WHERE school_id = %s ORDER BY emp_code ASC, id ASC;",
                (sid,),
            )
            teachers = cur.fetchall()
        out = []
        for t in teachers:
            is_own_teacher = bool(session and session.get("role") == "teacher" and session.get("subject_id") and int(session["subject_id"]) == int(t["id"]))
            allow_this_photo = allow_teacher_photo and (not (session and session.get("role") == "teacher") or is_own_teacher)
            td = sanitize_teacher_row(t, allow_photo=allow_this_photo)
            if effective_view == "student":
                td["phone"] = ""
                td["alt_phone"] = ""
                td["email"] = ""
                td["dob"] = ""
                td["address"] = ""
                td["emergency_contact"] = ""
                td["login_pin"] = ""
            elif effective_view == "teacher":
                td["login_pin"] = ""
                if session and session.get("role") == "teacher" and not is_own_teacher:
                    td["alt_phone"] = ""
                    td["dob"] = ""
                    td["address"] = ""
                    td["emergency_contact"] = ""
            cur.execute(
                "SELECT status, note FROM teacher_attendance_history WHERE teacher_id = %s AND att_date = %s;",
                (t["id"], target_date),
            )
            h_row = cur.fetchone()
            if h_row:
                td["date_status"] = h_row["status"]
                td["date_note"] = h_row["note"] or ""
            else:
                td["date_status"] = t["status"] if target_date == today_iso else "PRESENT"
                td["date_note"] = ""
            cur.execute(
                "SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('PRESENT', 'HALF-DAY') THEN 1 ELSE 0 END) AS present_cnt "
                "FROM teacher_attendance_history WHERE teacher_id = %s;",
                (t["id"],),
            )
            agg = cur.fetchone()
            td["logged_days"] = int(agg["total"] or 0)
            td["present_days"] = int(agg["present_cnt"] or 0)
            td["att_date"] = target_date
            cur.execute("SELECT username FROM auth_users WHERE role = 'teacher' AND school_id = %s AND subject_id = %s LIMIT 1;", (sid, t["id"]))
            au = cur.fetchone()
            td["login_username"] = au["username"] if au and au.get("username") else ""
            out.append(td)
        return out
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/teachers")
def create_teacher(
    payload: TeacherCreate,
    session: dict = Depends(require_roles("admin", "management")),
):
    sid_in = enforce_school_scope(session, payload.school_id)
    full_name = clean_text(payload.full_name, 120)
    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Teacher full name is required")
    emp_code = clean_text(payload.emp_code, 20)
    subject = clean_text(payload.subject, 100)
    assigned_classes = clean_text(payload.assigned_classes, 120)
    primary_class_section = clean_text(payload.primary_class_section, 40)
    experience_years = clean_text(payload.experience_years, 30)
    education = clean_text(payload.education, 160)
    email = clean_text(payload.email, 140)
    phone = clean_phone(payload.phone)
    alt_phone = clean_phone(payload.alt_phone)
    dob = validate_dob_ddmmyyyy(payload.dob)
    joining_date = clean_text(payload.joining_date, 20)
    address = (payload.address or "").strip()[:500]
    emergency_contact = clean_text(payload.emergency_contact, 120)
    login_pin = clean_text(payload.login_pin or "1234", 20) or "1234"
    photo = validate_passport_photo(payload.photo_data)

    if primary_class_section and primary_class_section not in [x.strip() for x in assigned_classes.split(",") if x.strip()]:
        assigned_classes = f"{primary_class_section}, {assigned_classes}".strip(", ") if assigned_classes else primary_class_section

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = sid_in if sid_in is not None else default_school_id(cur)
        if not emp_code:
            cur.execute("SELECT COUNT(*) AS cnt FROM teachers WHERE school_id = %s;", (sid,))
            emp_code = f"T-{(cur.fetchone()['cnt'] or 0) + 1:02d}"
        cur.execute(
            """
            INSERT INTO teachers (
                school_id, emp_code, full_name, subject, assigned_classes, phone, status,
                primary_class_section, is_primary_teacher, is_subject_teacher, is_sub_coordinator, experience_years,
                education, email, alt_phone, dob, joining_date, address, emergency_contact, login_pin, photo_data
            )
            VALUES (%s,%s,%s,%s,%s,%s,'PRESENT',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            RETURNING *;
            """,
            (
                sid, emp_code, full_name, subject, assigned_classes, phone,
                primary_class_section, bool(payload.is_primary_teacher), bool(payload.is_subject_teacher), bool(payload.is_sub_coordinator),
                experience_years, education, email, alt_phone, dob, joining_date, address,
                emergency_contact, login_pin, photo,
            ),
        )
        created = sanitize_teacher_row(cur.fetchone(), allow_photo=False)
        created["date_status"] = "PRESENT"
        created["date_note"] = ""
        created["logged_days"] = 0
        created["present_days"] = 0
        cur.execute("SELECT * FROM schools WHERE id = %s;", (sid,))
        sc_row = cur.fetchone()
        if sc_row:
            created["login_username"] = sync_teacher_auth_user(cur, created, dict(sc_row))
        _seed_schedule_for_teacher(cur, sid, created, overwrite=False, actor_role=session.get("role", "management"), actor_name=session.get("display_name", ""))
        ensure_and_sync_whatsapp_group(cur, sid, "ALL")
        cur.execute("SELECT DISTINCT grade FROM whatsapp_groups WHERE school_id = %s;", (sid,))
        for g_row in cur.fetchall():
            ensure_and_sync_whatsapp_group(cur, sid, g_row["grade"])
        conn.commit()
        return created
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/teachers/import-template.csv")
def download_teachers_import_template():
    """Download ready-to-fill CSV template for bulk teacher import."""
    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow([
        "emp_code", "full_name", "subject", "assigned_classes", "primary_class_section",
        "is_primary_teacher", "is_subject_teacher", "phone", "alt_phone", "email",
        "education", "experience_years", "joining_date", "dob",
        "emergency_contact", "address", "login_pin",
    ])
    writer.writerow([
        "T-05", "Deepa Nair", "Mathematics", "5-A, 6-A, 7-A", "5-A",
        "Yes", "Yes", "9845033101", "", "deepa.nair@school.edu.in",
        "M.Sc. Mathematics, B.Ed", "7 Years", "2026-06-01", "12051990",
        "Kiran Nair 9845033199", "Indiranagar, Bengaluru", "1234",
    ])
    writer.writerow([
        "T-06", "Arjun Shetty", "Science & Computer", "6-A, 7-A, 8-A", "",
        "No", "Yes", "9845033102", "", "arjun.shetty@school.edu.in",
        "B.Sc., B.Ed", "4 Years", "2026-06-01", "20091993",
        "Suma Shetty 9845033198", "Benson Town, Bengaluru", "1234",
    ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=shikshalite_teachers_import_template.csv"},
    )


@app.post("/api/v1/teachers/bulk-import")
def bulk_import_teachers(
    payload: BulkCsvImportPayload,
    session: dict = Depends(require_roles("admin", "management")),
):
    """STRICTLY ADMIN & MANAGEMENT ONLY: Bulk import or upsert teachers from CSV with row-level validation."""
    scoped_sid = enforce_school_scope(session, payload.school_id)
    _, rows = _parse_bulk_csv(payload.csv_text)

    conn = get_conn()
    cur = conn.cursor()
    created_cnt = 0
    updated_cnt = 0
    skipped_cnt = 0
    errors = []

    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        if sid is None:
            raise HTTPException(status_code=400, detail="School not found")
        cur.execute("SELECT * FROM schools WHERE id = %s;", (sid,))
        sc_row = cur.fetchone()
        if not sc_row:
            raise HTTPException(status_code=404, detail="School not found")
        sc_dict = dict(sc_row)

        cur.execute("SELECT COUNT(*) AS cnt FROM teachers WHERE school_id = %s;", (sid,))
        seq_counter = int(cur.fetchone()["cnt"] or 0)

        for row_num, r in rows:
            full_name = clean_text(_pick_csv_val(r, ("full_name", "teacher_name", "name")), 120)
            emp_code = clean_text(_pick_csv_val(r, ("emp_code", "employee_code", "code", "staff_code", "teacher_code")), 20)
            if len(full_name) < 2:
                errors.append({"row": row_num, "identifier": emp_code or f"Row {row_num}", "error": "Missing or invalid full_name (min 2 chars)"})
                continue

            cur.execute("SAVEPOINT sp_tr_import;")
            try:
                subject = clean_text(_pick_csv_val(r, ("subject", "subjects", "specialization")), 100)
                assigned_classes = clean_text(_pick_csv_val(r, ("assigned_classes", "classes")), 120)
                primary_class_section = clean_text(_pick_csv_val(r, ("primary_class_section", "class_teacher_of", "primary_class")), 40)
                is_primary_teacher = _parse_csv_bool(_pick_csv_val(r, ("is_primary_teacher", "primary_teacher", "class_teacher")), bool(primary_class_section))
                is_subject_teacher = _parse_csv_bool(_pick_csv_val(r, ("is_subject_teacher", "subject_teacher")), True)
                phone = clean_phone(_pick_csv_val(r, ("phone", "mobile", "contact")))
                alt_phone = clean_phone(_pick_csv_val(r, ("alt_phone", "alternate_phone")))
                email = clean_text(_pick_csv_val(r, ("email", "teacher_email")), 140)
                education = clean_text(_pick_csv_val(r, ("education", "qualification")), 160)
                experience_years = clean_text(_pick_csv_val(r, ("experience_years", "experience")), 30)
                joining_date = clean_text(_pick_csv_val(r, ("joining_date", "joined_on")), 20)
                dob = _parse_csv_dob(_pick_csv_val(r, ("dob", "date_of_birth")))
                emergency_contact = clean_text(_pick_csv_val(r, ("emergency_contact",)), 120)
                address = _pick_csv_val(r, ("address", "residential_address"))[:500]
                login_pin = clean_text(_pick_csv_val(r, ("login_pin", "pin", "password")) or "1234", 20) or "1234"

                if primary_class_section and primary_class_section not in [x.strip() for x in assigned_classes.split(",") if x.strip()]:
                    assigned_classes = f"{primary_class_section}, {assigned_classes}".strip(", ") if assigned_classes else primary_class_section

                existing = None
                if emp_code:
                    cur.execute(
                        "SELECT * FROM teachers WHERE school_id = %s AND LOWER(emp_code) = LOWER(%s) LIMIT 1;",
                        (sid, emp_code),
                    )
                    existing = cur.fetchone()
                if not existing and email:
                    cur.execute(
                        "SELECT * FROM teachers WHERE school_id = %s AND LOWER(email) = LOWER(%s) LIMIT 1;",
                        (sid, email),
                    )
                    existing = cur.fetchone()

                if existing:
                    if not payload.update_existing:
                        skipped_cnt += 1
                        errors.append({"row": row_num, "identifier": f"{emp_code or email} ({full_name})", "error": "Teacher already exists (skipped)"})
                        cur.execute("RELEASE SAVEPOINT sp_tr_import;")
                        continue
                    cur.execute(
                        """
                        UPDATE teachers SET
                            emp_code = COALESCE(NULLIF(%s, ''), emp_code),
                            full_name = %s,
                            subject = COALESCE(NULLIF(%s, ''), subject),
                            assigned_classes = COALESCE(NULLIF(%s, ''), assigned_classes),
                            primary_class_section = COALESCE(NULLIF(%s, ''), primary_class_section),
                            is_primary_teacher = %s,
                            is_subject_teacher = %s,
                            phone = COALESCE(NULLIF(%s, ''), phone),
                            alt_phone = COALESCE(NULLIF(%s, ''), alt_phone),
                            email = COALESCE(NULLIF(%s, ''), email),
                            education = COALESCE(NULLIF(%s, ''), education),
                            experience_years = COALESCE(NULLIF(%s, ''), experience_years),
                            joining_date = COALESCE(NULLIF(%s, ''), joining_date),
                            dob = COALESCE(NULLIF(%s, ''), dob),
                            emergency_contact = COALESCE(NULLIF(%s, ''), emergency_contact),
                            address = COALESCE(NULLIF(%s, ''), address),
                            login_pin = COALESCE(NULLIF(%s, ''), login_pin)
                        WHERE id = %s
                        RETURNING *;
                        """,
                        (
                            emp_code, full_name, subject, assigned_classes, primary_class_section,
                            is_primary_teacher, is_subject_teacher,
                            phone, alt_phone, email, education, experience_years,
                            joining_date, dob, emergency_contact, address, login_pin,
                            existing["id"],
                        ),
                    )
                    tr_row = dict(cur.fetchone())
                    sync_teacher_auth_user(cur, tr_row, sc_dict)
                    if _pick_csv_val(r, ("login_pin", "pin", "password")):
                        cur.execute(
                            "UPDATE auth_users SET password_hash = %s WHERE role = 'teacher' AND school_id = %s AND subject_id = %s;",
                            (hash_password(login_pin), sid, tr_row["id"]),
                        )
                    updated_cnt += 1
                else:
                    if not emp_code:
                        seq_counter += 1
                        emp_code = f"T-{seq_counter:02d}"
                        while True:
                            cur.execute("SELECT 1 FROM teachers WHERE school_id = %s AND LOWER(emp_code) = LOWER(%s);", (sid, emp_code))
                            if not cur.fetchone():
                                break
                            seq_counter += 1
                            emp_code = f"T-{seq_counter:02d}"
                    cur.execute(
                        """
                        INSERT INTO teachers (
                            school_id, emp_code, full_name, subject, assigned_classes, phone, status,
                            primary_class_section, is_primary_teacher, is_subject_teacher, experience_years,
                            education, email, alt_phone, dob, joining_date, address, emergency_contact, login_pin, photo_data
                        )
                        VALUES (%s,%s,%s,%s,%s,%s,'PRESENT',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'')
                        RETURNING *;
                        """,
                        (
                            sid, emp_code, full_name, subject, assigned_classes, phone,
                            primary_class_section, is_primary_teacher, is_subject_teacher,
                            experience_years, education, email, alt_phone, dob, joining_date,
                            address, emergency_contact, login_pin,
                        ),
                    )
                    tr_row = dict(cur.fetchone())
                    sync_teacher_auth_user(cur, tr_row, sc_dict)
                    _seed_schedule_for_teacher(
                        cur, sid, tr_row, overwrite=False,
                        actor_role=session.get("role", "management"),
                        actor_name=session.get("display_name", ""),
                    )
                    created_cnt += 1

                cur.execute("RELEASE SAVEPOINT sp_tr_import;")
            except HTTPException as hex_err:
                cur.execute("ROLLBACK TO SAVEPOINT sp_tr_import;")
                cur.execute("RELEASE SAVEPOINT sp_tr_import;")
                errors.append({"row": row_num, "identifier": f"{emp_code or 'Teacher'} ({full_name})", "error": str(hex_err.detail)})
            except Exception as exc:
                cur.execute("ROLLBACK TO SAVEPOINT sp_tr_import;")
                cur.execute("RELEASE SAVEPOINT sp_tr_import;")
                errors.append({"row": row_num, "identifier": f"{emp_code or 'Teacher'} ({full_name})", "error": str(exc)[:180]})

        if created_cnt or updated_cnt:
            ensure_and_sync_whatsapp_group(cur, sid, "ALL")
            cur.execute("SELECT DISTINCT grade FROM whatsapp_groups WHERE school_id = %s;", (sid,))
            for g_row in cur.fetchall():
                ensure_and_sync_whatsapp_group(cur, sid, g_row["grade"])
        conn.commit()
        return {
            "total_rows": len(rows),
            "created": created_cnt,
            "updated": updated_cnt,
            "skipped": skipped_cnt,
            "error_count": len(errors),
            "errors": errors[:100],
        }
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/teachers/{teacher_id}")
def update_teacher(
    teacher_id: int,
    payload: TeacherUpdate,
    session: dict = Depends(require_roles("admin", "management")),
):
    data = fields_set(payload)
    sets, values = [], []
    text_limits = {
        "emp_code": 20, "full_name": 120, "subject": 100, "assigned_classes": 120,
        "primary_class_section": 40, "experience_years": 30, "education": 160,
        "email": 140, "joining_date": 20, "emergency_contact": 120, "login_pin": 20,
    }
    for col, lim in text_limits.items():
        if col in data and data[col] is not None:
            val = clean_text(data[col], lim)
            if col == "full_name" and len(val) < 2:
                raise HTTPException(status_code=400, detail="Teacher full name is required")
            sets.append(f"{col} = %s")
            values.append(val)
    for bcol in ("is_primary_teacher", "is_subject_teacher", "is_sub_coordinator"):
        if bcol in data and data[bcol] is not None:
            sets.append(f"{bcol} = %s")
            values.append(bool(data[bcol]))
    for pcol in ("phone", "alt_phone"):
        if pcol in data and data[pcol] is not None:
            sets.append(f"{pcol} = %s")
            values.append(clean_phone(data[pcol]))
    if "dob" in data and data["dob"] is not None:
        sets.append("dob = %s")
        values.append(validate_dob_ddmmyyyy(data["dob"]))
    if "address" in data and data["address"] is not None:
        sets.append("address = %s")
        values.append(str(data["address"]).strip()[:500])
    if "status" in data and data["status"] is not None:
        sets.append("status = %s")
        values.append(normalize_teacher_status(data["status"]))
    if "photo_data" in data and data["photo_data"] is not None:
        sets.append("photo_data = %s")
        values.append(validate_passport_photo(data["photo_data"]))
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id FROM teachers WHERE id = %s;", (teacher_id,))
        existing = cur.fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Teacher not found")
        enforce_school_scope(session, existing["school_id"])
        cur.execute(
            f"UPDATE teachers SET {', '.join(sets)} WHERE id = %s RETURNING *;",
            (*values, teacher_id),
        )
        updated = cur.fetchone()
        # Dynamically sync active Teacher sessions & WhatsApp Groups
        cur.execute(
            """
            UPDATE auth_sessions
            SET display_name = %s,
                meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object(
                    'emp_code', %s,
                    'subject', %s,
                    'assigned_classes', %s,
                    'primary_class_section', %s,
                    'is_primary_teacher', %s,
                    'is_subject_teacher', %s,
                    'experience_years', %s,
                    'education', %s
                )
            WHERE role = 'teacher' AND subject_id = %s;
            """,
            (
                updated["full_name"], updated["emp_code"] or "", updated["subject"] or "",
                updated["assigned_classes"] or "", updated.get("primary_class_section") or "",
                bool(updated.get("is_primary_teacher")),
                True if updated.get("is_subject_teacher") is None else bool(updated.get("is_subject_teacher")),
                updated.get("experience_years") or "", updated.get("education") or "",
                teacher_id,
            ),
        )
        cur.execute("SELECT * FROM schools WHERE id = %s;", (updated["school_id"],))
        sc_row = cur.fetchone()
        res_t = sanitize_teacher_row(updated, allow_photo=False)
        if sc_row:
            res_t["login_username"] = sync_teacher_auth_user(cur, dict(updated), dict(sc_row))
            if "login_pin" in data and data["login_pin"]:
                cur.execute(
                    "UPDATE auth_users SET password_hash = %s WHERE role = 'teacher' AND school_id = %s AND subject_id = %s;",
                    (hash_password(str(data["login_pin"]).strip()), updated["school_id"], teacher_id),
                )
        ensure_and_sync_whatsapp_group(cur, updated["school_id"], "ALL")
        cur.execute("SELECT DISTINCT grade FROM whatsapp_groups WHERE school_id = %s;", (updated["school_id"],))
        for g_row in cur.fetchall():
            ensure_and_sync_whatsapp_group(cur, updated["school_id"], g_row["grade"])
        conn.commit()
        return res_t
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/teachers/{teacher_id}/photo")
def upload_teacher_passport_photo(
    teacher_id: int,
    payload: PhotoUploadPayload,
    session: dict = Depends(require_roles("admin", "management")),
):
    """Only Admin & Management can upload a teacher's passport photo (viewable only in Teacher View)."""
    photo = validate_passport_photo(payload.photo_data)
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id FROM teachers WHERE id = %s;", (teacher_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Teacher not found")
        enforce_school_scope(session, row["school_id"])
        cur.execute("UPDATE teachers SET photo_data = %s WHERE id = %s;", (photo, teacher_id))
        conn.commit()
        return {"updated": True, "teacher_id": teacher_id, "has_photo": bool(photo)}
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/teachers/{teacher_id}")
def delete_teacher(
    teacher_id: int,
    session: dict = Depends(require_roles("admin", "management")),
):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, school_id, full_name FROM teachers WHERE id = %s;", (teacher_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Teacher not found")
        sid = row["school_id"]
        enforce_school_scope(session, sid)
        # Clean up all dependent references explicitly so deletion always succeeds cleanly
        cur.execute("DELETE FROM teacher_attendance_history WHERE teacher_id = %s;", (teacher_id,))
        cur.execute("DELETE FROM teacher_schedules WHERE teacher_id = %s;", (teacher_id,))
        cur.execute("UPDATE teacher_reviews SET teacher_id = NULL WHERE teacher_id = %s;", (teacher_id,))
        cur.execute(
            "UPDATE leave_requests SET substitute_teacher_id = NULL, substitute_teacher_name = '' WHERE substitute_teacher_id = %s;",
            (teacher_id,),
        )
        cur.execute("DELETE FROM auth_sessions WHERE role = 'teacher' AND subject_id = %s;", (teacher_id,))
        cur.execute("DELETE FROM auth_users WHERE role = 'teacher' AND subject_id = %s;", (teacher_id,))
        cur.execute("DELETE FROM teachers WHERE id = %s RETURNING id;", (teacher_id,))
        ensure_and_sync_whatsapp_group(cur, sid, "ALL")
        conn.commit()
        return {"deleted": True, "id": teacher_id}
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/teachers/{teacher_id}/attendance")
@app.patch("/api/v1/teachers/{teacher_id}/attendance")
def mark_teacher_attendance(
    teacher_id: int,
    payload: TeacherAttendanceUpsert,
    session: dict = Depends(require_roles("admin", "management")),
):
    status = normalize_teacher_status(payload.status)
    today_iso = datetime.now().strftime("%Y-%m-%d")
    att_date = clean_text(payload.att_date, 20) or today_iso
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", att_date):
        raise HTTPException(status_code=400, detail="Date must be in YYYY-MM-DD format")
    note = clean_text(payload.note, 240)

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, school_id FROM teachers WHERE id = %s;", (teacher_id,))
        teacher = cur.fetchone()
        if not teacher:
            raise HTTPException(status_code=404, detail="Teacher not found")
        enforce_school_scope(session, teacher["school_id"])
        cur.execute(
            """
            INSERT INTO teacher_attendance_history (teacher_id, school_id, att_date, status, note)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (teacher_id, att_date)
            DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note
            RETURNING *;
            """,
            (teacher_id, teacher["school_id"], att_date, status, note),
        )
        hist = cur.fetchone()
        if att_date == today_iso:
            cur.execute("UPDATE teachers SET status = %s WHERE id = %s;", (status, teacher_id))
        conn.commit()
        return dict(hist)
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/teachers/mark-all-present")
def mark_all_teachers_present(
    payload: TeacherMarkAllRequest,
    session: dict = Depends(require_roles("admin", "management")),
):
    sid_in = enforce_school_scope(session, payload.school_id)
    today_iso = datetime.now().strftime("%Y-%m-%d")
    att_date = clean_text(payload.att_date, 20) or today_iso
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = sid_in if sid_in is not None else default_school_id(cur)
        cur.execute("SELECT id FROM teachers WHERE school_id = %s;", (sid,))
        rows = cur.fetchall()
        for r in rows:
            cur.execute(
                """
                INSERT INTO teacher_attendance_history (teacher_id, school_id, att_date, status, note)
                VALUES (%s, %s, %s, 'PRESENT', '')
                ON CONFLICT (teacher_id, att_date)
                DO UPDATE SET status = 'PRESENT';
                """,
                (r["id"], sid, att_date),
            )
            if att_date == today_iso:
                cur.execute("UPDATE teachers SET status = 'PRESENT' WHERE id = %s;", (r["id"],))
        conn.commit()
        return {"updated": len(rows), "att_date": att_date}
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/teachers/attendance-reports")
def get_teacher_attendance_reports(
    school_id: Optional[int] = None,
    month: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    session: dict = Depends(require_roles("admin", "management")),
):
    """Monthly or Custom Date Range teacher attendance report (strictly Admin & Management only)."""
    school_id = enforce_school_scope(session, school_id)
    today = datetime.now().date()
    if start_date and end_date:
        s_dt = clean_text(start_date, 20)
        e_dt = clean_text(end_date, 20)
        if not (re.fullmatch(r"\d{4}-\d{2}-\d{2}", s_dt) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", e_dt)):
            raise HTTPException(status_code=400, detail="Dates must be in YYYY-MM-DD format")
        if s_dt > e_dt:
            s_dt, e_dt = e_dt, s_dt
    elif month and re.fullmatch(r"\d{4}-\d{2}", month.strip()):
        y, m = map(int, month.strip().split("-"))
        next_m = datetime(y + (1 if m == 12 else 0), (m % 12) + 1, 1).date()
        s_dt = f"{y:04d}-{m:02d}-01"
        e_dt = (next_m - timedelta(days=1)).isoformat()
    else:
        s_dt = today.replace(day=1).isoformat()
        e_dt = today.isoformat()

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        cur.execute(
            """
            SELECT
                t.id AS teacher_id, t.emp_code, t.full_name, t.subject,
                COALESCE(t.primary_class_section, '') AS primary_class_section,
                COALESCE(t.is_primary_teacher, FALSE) AS is_primary_teacher,
                COALESCE(t.is_subject_teacher, TRUE) AS is_subject_teacher,
                COUNT(h.id) AS total_days,
                COALESCE(SUM(CASE WHEN UPPER(h.status) = 'PRESENT' THEN 1 ELSE 0 END), 0) AS present_days,
                COALESCE(SUM(CASE WHEN UPPER(h.status) = 'HALF-DAY' THEN 1 ELSE 0 END), 0) AS half_days,
                COALESCE(SUM(CASE WHEN UPPER(h.status) = 'ABSENT' THEN 1 ELSE 0 END), 0) AS absent_days,
                COALESCE(SUM(CASE WHEN UPPER(h.status) = 'LEAVE' THEN 1 ELSE 0 END), 0) AS leave_days
            FROM teachers t
            LEFT JOIN teacher_attendance_history h
              ON h.teacher_id = t.id AND h.att_date BETWEEN %s AND %s
            WHERE t.school_id = %s
            GROUP BY t.id, t.emp_code, t.full_name, t.subject, t.primary_class_section, t.is_primary_teacher, t.is_subject_teacher
            ORDER BY t.emp_code ASC, t.id ASC;
            """,
            (s_dt, e_dt, sid),
        )
        records = []
        for r in cur.fetchall():
            d = dict(r)
            tot = int(d["total_days"] or 0)
            p_d = int(d["present_days"] or 0)
            h_d = int(d["half_days"] or 0)
            a_d = int(d["absent_days"] or 0)
            l_d = int(d["leave_days"] or 0)
            eff = p_d + 0.5 * h_d
            d["total_days"] = tot
            d["present_days"] = p_d
            d["half_days"] = h_d
            d["absent_days"] = a_d
            d["leave_days"] = l_d
            d["attendance_pct"] = round((eff / tot) * 100, 1) if tot > 0 else 0.0
            records.append(d)
        return {
            "start_date": s_dt,
            "end_date": e_dt,
            "total_teachers": len(records),
            "records": records,
        }
    finally:
        cur.close()
        conn.close()


# ---------- Confidential Post-Exam Teacher Reviews (Students Submit; ONLY Management Views) ----------

@app.post("/api/v1/teacher-reviews")
def submit_teacher_review(payload: TeacherReviewCreate, session: Optional[dict] = Depends(get_optional_session), x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View")):
    """Students submit confidential feedback for a teacher after an exam. Returns confirmation only."""
    if not (1 <= int(payload.rating) <= 5):
        raise HTTPException(status_code=400, detail="Rating must be between 1 and 5 stars")
    feedback = (payload.feedback or "").strip()[:1500]
    grade = clean_text(payload.grade or "5-A", 40) or "5-A"
    test_name = clean_text(payload.test_name, 120)
    student_name = clean_text(payload.student_name, 120)

    conn = get_conn()
    cur = conn.cursor()
    try:
        teacher = None
        if payload.teacher_id is not None:
            cur.execute("SELECT id, school_id, full_name FROM teachers WHERE id = %s;", (payload.teacher_id,))
            teacher = cur.fetchone()
            if not teacher:
                raise HTTPException(status_code=404, detail="Teacher not found")
        sid = payload.school_id if payload.school_id is not None else (teacher["school_id"] if teacher else default_school_id(cur))

        resolved_test_name = test_name
        if payload.test_id is not None and not resolved_test_name:
            cur.execute("SELECT name FROM tests WHERE id = %s;", (payload.test_id,))
            tr = cur.fetchone()
            if tr:
                resolved_test_name = tr["name"]
        if not resolved_test_name:
            resolved_test_name = "Exam"

        resolved_student_name = student_name
        if payload.student_id is not None and not resolved_student_name:
            cur.execute("SELECT full_name FROM students WHERE id = %s;", (payload.student_id,))
            sr = cur.fetchone()
            if sr:
                resolved_student_name = sr["full_name"]

        # Upsert per (school, grade, test, optional teacher, student)
        cur.execute(
            """
            SELECT id FROM teacher_reviews
            WHERE school_id = %s AND grade = %s AND COALESCE(test_id, 0) = COALESCE(%s, 0)
              AND COALESCE(teacher_id, 0) = COALESCE(%s, 0) AND COALESCE(student_id, 0) = COALESCE(%s, 0);
            """,
            (sid, grade, payload.test_id, payload.teacher_id, payload.student_id),
        )
        existing = cur.fetchone()
        if existing:
            cur.execute(
                """
                UPDATE teacher_reviews
                SET rating = %s, feedback = %s, is_anonymous = %s, test_name = %s, student_name = %s, created_at = CURRENT_TIMESTAMP
                WHERE id = %s
                RETURNING id;
                """,
                (int(payload.rating), feedback, bool(payload.is_anonymous), resolved_test_name, resolved_student_name, existing["id"]),
            )
            rid = cur.fetchone()["id"]
        else:
            cur.execute(
                """
                INSERT INTO teacher_reviews (
                    school_id, grade, test_id, test_name, teacher_id, student_id, student_name, is_anonymous, rating, feedback
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    sid, grade, payload.test_id, resolved_test_name,
                    payload.teacher_id, payload.student_id, resolved_student_name,
                    bool(payload.is_anonymous), int(payload.rating), feedback,
                ),
            )
            rid = cur.fetchone()["id"]
        log_actor_name = "Anonymous Student" if payload.is_anonymous else (resolved_student_name or (session.get("display_name") if session else "Student"))
        record_activity_log(
            cur, sid, session,
            "UPDATE" if existing else "ENTRY",
            "Exam Feedback",
            f"{'Updated' if existing else 'Submitted'} post-exam feedback ({int(payload.rating)}/5 stars) for '{resolved_test_name}' (Class {grade})",
            grade=grade,
            target_name=resolved_test_name,
            actor_view=x_actor_view,
            force_role="student",
            force_actor_name=log_actor_name,
            force_actor_id=None if payload.is_anonymous else payload.student_id,
        )
        conn.commit()
        return {
            "submitted": True,
            "id": rid,
            "teacher_id": payload.teacher_id,
            "test_id": payload.test_id,
            "test_name": resolved_test_name,
            "student_id": payload.student_id,
        }
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/teacher-reviews/submitted")
def list_student_submitted_review_keys(
    school_id: Optional[int] = None,
    grade: Optional[str] = None,
    student_id: Optional[int] = None,
    session: Optional[dict] = Depends(get_optional_session),
):
    """Return ONLY lightweight submission flags (no ratings, no feedback text) so Student View knows which exams were reviewed."""
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        stu_scope_id, live_grade = get_student_scope(cur, session)
        if stu_scope_id is not None:
            student_id = stu_scope_id
            grade = live_grade
        if student_id is None:
            return []
        if grade and grade.strip():
            cur.execute(
                """
                SELECT test_id, test_name, teacher_id
                FROM teacher_reviews
                WHERE school_id = %s AND grade = %s AND student_id = %s;
                """,
                (sid, grade.strip(), student_id),
            )
        else:
            cur.execute(
                """
                SELECT test_id, test_name, teacher_id
                FROM teacher_reviews
                WHERE school_id = %s AND student_id = %s;
                """,
                (sid, student_id),
            )
        return cur.fetchall()
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/teacher-reviews")
def list_teacher_reviews_management_only(
    school_id: Optional[int] = None,
    view: str = "management",
    teacher_id: Optional[int] = None,
    test_id: Optional[int] = None,
    session: dict = Depends(require_roles("admin", "management")),
):
    """STRICTLY MANAGEMENT-ONLY endpoint to view post-exam teacher reviews & rating summaries."""
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        clauses = ["r.school_id = %s"]
        params = [sid]
        if teacher_id is not None:
            clauses.append("r.teacher_id = %s")
            params.append(teacher_id)
        if test_id is not None:
            clauses.append("r.test_id = %s")
            params.append(test_id)

        cur.execute(
            f"""
            SELECT r.id, r.school_id, r.grade, r.test_id, r.test_name, r.teacher_id,
                   COALESCE(t.full_name, 'General Exam Feedback') AS teacher_name,
                   COALESCE(t.subject, '') AS teacher_subject,
                   r.student_id, r.student_name, r.is_anonymous, r.rating, r.feedback,
                   TO_CHAR(r.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
            FROM teacher_reviews r
            LEFT JOIN teachers t ON t.id = r.teacher_id
            WHERE {' AND '.join(clauses)}
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 300;
            """,
            tuple(params),
        )
        rows = []
        for row in cur.fetchall():
            d = dict(row)
            d["display_student"] = "Anonymous Student" if d["is_anonymous"] else (d["student_name"] or "Student")
            rows.append(d)

        cur.execute(
            """
            SELECT t.id AS teacher_id, t.full_name AS teacher_name, t.subject,
                   COUNT(r.id) AS review_count,
                   ROUND(AVG(r.rating)::numeric, 2) AS avg_rating
            FROM teachers t
            LEFT JOIN teacher_reviews r ON r.teacher_id = t.id AND r.school_id = %s
            WHERE t.school_id = %s
            GROUP BY t.id, t.full_name, t.subject
            ORDER BY t.emp_code ASC, t.id ASC;
            """,
            (sid, sid),
        )
        summaries = []
        for s in cur.fetchall():
            sd = dict(s)
            sd["review_count"] = int(sd["review_count"] or 0)
            sd["avg_rating"] = float(sd["avg_rating"]) if sd["avg_rating"] is not None else None
            summaries.append(sd)

        return {
            "reviews": rows,
            "teacher_summaries": summaries,
            "total_reviews": len(rows),
        }
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/teacher-reviews/{review_id}")
def delete_teacher_review(review_id: int, view: str = "management", _session: dict = Depends(require_roles("admin", "management"))):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("DELETE FROM teacher_reviews WHERE id = %s RETURNING id;", (review_id,))
        deleted = cur.fetchone()
        if not deleted:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Review not found")
        conn.commit()
        return {"deleted": True, "id": review_id}
    finally:
        cur.close()
        conn.close()


# ---------- Auto-Synced Class WhatsApp Groups (Teachers + Students/Parents) ----------

@app.get("/api/v1/whatsapp-groups")
def get_whatsapp_groups(
    school_id: Optional[int] = None,
    grade: Optional[str] = None,
    view: str = "management",
    session: Optional[dict] = Depends(get_optional_session),
):
    """Auto-create & sync the WhatsApp group for the requested class (and school-wide ALL) from entered teachers & students."""
    school_id = enforce_school_scope(session, school_id)
    clean_view = resolve_effective_view(view, session)
    if clean_view != "management":
        return {"active_group": None, "groups": []}
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        if sid is None:
            return {"active_group": None, "groups": []}
        stu_scope_id, live_grade = get_student_scope(cur, session)
        groups_out = []
        target_grade = live_grade if live_grade else ("ALL" if not grade or grade.strip().upper() == "ALL" else grade.strip())
        active_grp = ensure_and_sync_whatsapp_group(cur, sid, target_grade)
        all_grp = active_grp if target_grade == "ALL" else ensure_and_sync_whatsapp_group(cur, sid, "ALL")
        conn.commit()

        # In Student View, NEVER expose other students' info — only teachers and the logged-in student
        def sanitize_group_for_view(g: dict) -> dict:
            if clean_view == "management":
                return g
            copy_g = dict(g)
            copy_g["webhook_url"] = ""
            if clean_view == "student":
                filtered = [
                    {
                        "member_type": m["member_type"],
                        "name": m["name"] if m["member_type"] == "TEACHER" else (m.get("student_name") or m["name"]),
                        "subtitle": m["subtitle"],
                        "grade": m["grade"],
                    }
                    for m in g.get("members", [])
                    if m["member_type"] == "TEACHER" or (stu_scope_id is not None and m.get("entity_id") == stu_scope_id)
                ]
                copy_g["members"] = filtered
                copy_g["student_count"] = 1 if stu_scope_id is not None else 0
                copy_g["member_count"] = len(filtered)
                copy_g["wa_reachable_count"] = copy_g["teacher_count"]
            return copy_g

        groups_out.append(sanitize_group_for_view(active_grp))
        if target_grade != "ALL":
            groups_out.append(sanitize_group_for_view(all_grp))

        return {
            "active_group": sanitize_group_for_view(active_grp),
            "groups": groups_out,
        }
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/whatsapp-groups/{group_id}")
def update_whatsapp_group(group_id: int, payload: WhatsAppGroupUpdate, view: str = "management", _session: dict = Depends(require_roles("admin", "management"))):
    """Management endpoint to configure WhatsApp Group name, invite link, auto-reminder toggle & webhook."""
    data = fields_set(payload)
    sets, values = [], []
    if "group_name" in data and data["group_name"] is not None:
        gn = clean_text(data["group_name"], 160)
        if not gn:
            raise HTTPException(status_code=400, detail="Group name cannot be empty")
        sets.append("group_name = %s")
        values.append(gn)
    if "invite_link" in data and data["invite_link"] is not None:
        sets.append("invite_link = %s")
        values.append(str(data["invite_link"]).strip()[:300])
    if "auto_remind_enabled" in data and data["auto_remind_enabled"] is not None:
        sets.append("auto_remind_enabled = %s")
        values.append(bool(data["auto_remind_enabled"]))
    if "webhook_url" in data and data["webhook_url"] is not None:
        sets.append("webhook_url = %s")
        values.append(str(data["webhook_url"]).strip()[:300])
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            f"UPDATE whatsapp_groups SET {', '.join(sets)} WHERE id = %s RETURNING *;",
            (*values, group_id),
        )
        row = cur.fetchone()
        if not row:
            conn.rollback()
            raise HTTPException(status_code=404, detail="WhatsApp group not found")
        synced = ensure_and_sync_whatsapp_group(cur, row["school_id"], row["grade"])
        conn.commit()
        return synced
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/whatsapp-groups/{group_id}/sync")
def sync_whatsapp_group_members(group_id: int, view: str = "management", _session: dict = Depends(require_roles("admin", "management"))):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id, grade FROM whatsapp_groups WHERE id = %s;", (group_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="WhatsApp group not found")
        synced = ensure_and_sync_whatsapp_group(cur, row["school_id"], row["grade"])
        conn.commit()
        return synced
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/whatsapp-groups/{group_id}/contacts.vcf")
def export_whatsapp_group_vcard(group_id: int):
    """Download a .vcf contact pack of all teachers & students/parents in this WhatsApp Group."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT school_id, grade, group_name FROM whatsapp_groups WHERE id = %s;", (group_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="WhatsApp group not found")
        synced = ensure_and_sync_whatsapp_group(cur, row["school_id"], row["grade"])
        cards = []
        seen = set()
        for m in synced["members"]:
            ph = m.get("wa_phone") or ""
            if not ph or ph in seen:
                continue
            seen.add(ph)
            fn = re.sub(r"[\r\n;]+", " ", m["name"])
            org = re.sub(r"[\r\n;]+", " ", synced["group_name"])
            cards.append(
                f"BEGIN:VCARD\r\nVERSION:3.0\r\nFN:{fn}\r\nORG:{org}\r\nTEL;TYPE=CELL:+{ph}\r\nEND:VCARD\r\n"
            )
        safe_grade = re.sub(r"[^A-Za-z0-9_-]+", "_", row["grade"])
        content = "".join(cards)
        return StreamingResponse(
            iter([content]),
            media_type="text/vcard",
            headers={"Content-Disposition": f"attachment; filename=whatsapp_group_{safe_grade}.vcf"},
        )
    finally:
        cur.close()
        conn.close()


# ---------- Academic Calendar & WhatsApp Group Event Reminders (Mgmt Writes; Students Read-Only) ----------

@app.get("/api/v1/calendar/events")
def list_calendar_events(
    school_id: Optional[int] = None,
    grade: Optional[str] = None,
    month: Optional[str] = None,
    event_type: Optional[str] = None,
    session: Optional[dict] = Depends(get_optional_session),
):
    """List calendar events/exams for a school & class (includes both 'ALL' and specific class events)."""
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        _, live_grade = get_student_scope(cur, session)
        eff_grade = live_grade if live_grade else grade
        cur.execute("SELECT short_name, name FROM schools WHERE id = %s;", (sid,))
        sc = cur.fetchone()
        school_short = (sc["short_name"] if sc else "School") or "School"

        clauses = ["school_id = %s"]
        params = [sid]
        if eff_grade and eff_grade.strip() and eff_grade.strip().upper() != "ALL":
            clauses.append("(UPPER(grade) = 'ALL' OR grade = %s)")
            params.append(eff_grade.strip())
        if month and re.fullmatch(r"\d{4}-\d{2}", month.strip()):
            clauses.append("event_date LIKE %s")
            params.append(month.strip() + "-%")
        if event_type and event_type.strip().upper() in ALLOWED_CALENDAR_TYPES:
            clauses.append("UPPER(event_type) = %s")
            params.append(event_type.strip().upper())

        cur.execute(
            f"""
            SELECT * FROM calendar_events
            WHERE {' AND '.join(clauses)}
            ORDER BY event_date ASC, event_time ASC, id ASC;
            """,
            tuple(params),
        )
        today_date = datetime.now().date()
        events = []
        due_reminders = []
        for r in cur.fetchall():
            d = dict(r)
            d["reminder_preview"] = build_event_reminder_message(school_short, d)
            try:
                ev_dt = datetime.strptime(d["event_date"], "%Y-%m-%d").date()
                days_until = (ev_dt - today_date).days
            except Exception:
                days_until = 999
            d["days_until"] = days_until
            d["is_reminder_due"] = (0 <= days_until <= int(d.get("remind_days_before") or 1)) and int(d.get("reminder_count") or 0) == 0
            events.append(d)
            if d["is_reminder_due"]:
                due_reminders.append(d)

        cur.execute(
            """
            SELECT r.*, e.title AS event_title, e.event_date, e.event_type
            FROM calendar_reminders r
            LEFT JOIN calendar_events e ON e.id = r.event_id
            WHERE r.school_id = %s
            ORDER BY r.id DESC LIMIT 40;
            """,
            (sid,),
        )
        reminder_logs = [dict(x) for x in cur.fetchall()]

        return {
            "events": events,
            "due_reminders": due_reminders,
            "reminder_logs": reminder_logs,
        }
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/calendar/events")
def create_calendar_event(payload: CalendarEventCreate, view: str = "management", session: dict = Depends(require_roles("admin", "management"))):
    """STRICTLY MANAGEMENT-ONLY endpoint to add events, exams, holidays, PTMs to the calendar."""
    payload.school_id = enforce_school_scope(session, payload.school_id)
    title = clean_text(payload.title, 180)
    if len(title) < 2:
        raise HTTPException(status_code=400, detail="Event / exam title is required")
    event_date = clean_text(payload.event_date, 20)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", event_date):
        raise HTTPException(status_code=400, detail="Event date must be in YYYY-MM-DD format")
    etype = (payload.event_type or "EVENT").strip().upper()
    if etype not in ALLOWED_CALENDAR_TYPES:
        etype = "EVENT"
    grade_raw = clean_text(payload.grade or "ALL", 40) or "ALL"
    grade = "ALL" if grade_raw.upper() == "ALL" else grade_raw
    remind_days = max(0, min(30, int(payload.remind_days_before if payload.remind_days_before is not None else 1)))

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = payload.school_id if payload.school_id is not None else default_school_id(cur)
        grp = ensure_and_sync_whatsapp_group(cur, sid, grade)
        cur.execute(
            """
            INSERT INTO calendar_events (
                school_id, grade, event_type, title, description, event_date, event_time, end_time,
                venue, remind_days_before, whatsapp_group_id, created_by
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'School Management')
            RETURNING *;
            """,
            (
                sid, grade, etype, title, (payload.description or "").strip()[:2000],
                event_date, clean_text(payload.event_time, 20), clean_text(payload.end_time, 20),
                clean_text(payload.venue, 140), remind_days, grp["id"],
            ),
        )
        created = dict(cur.fetchone())
        dispatch_info = None
        if payload.send_reminder_now:
            dispatch_info = dispatch_calendar_event_reminder(cur, created)
            created = dispatch_info["event"]
        conn.commit()
        return {"event": created, "reminder_dispatch": dispatch_info}
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/calendar/events/{event_id}")
def update_calendar_event(event_id: int, payload: CalendarEventUpdate, view: str = "management", _session: dict = Depends(require_roles("admin", "management"))):
    data = fields_set(payload)
    sets, values = [], []
    if "grade" in data and data["grade"] is not None:
        g_raw = clean_text(data["grade"] or "ALL", 40) or "ALL"
        sets.append("grade = %s")
        values.append("ALL" if g_raw.upper() == "ALL" else g_raw)
    if "event_type" in data and data["event_type"] is not None:
        et = str(data["event_type"]).strip().upper()
        if et in ALLOWED_CALENDAR_TYPES:
            sets.append("event_type = %s")
            values.append(et)
    if "title" in data and data["title"] is not None:
        t_clean = clean_text(data["title"], 180)
        if len(t_clean) < 2:
            raise HTTPException(status_code=400, detail="Event title is required")
        sets.append("title = %s")
        values.append(t_clean)
    if "description" in data and data["description"] is not None:
        sets.append("description = %s")
        values.append(str(data["description"]).strip()[:2000])
    if "event_date" in data and data["event_date"] is not None:
        ed = clean_text(data["event_date"], 20)
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", ed):
            raise HTTPException(status_code=400, detail="Date must be YYYY-MM-DD")
        sets.append("event_date = %s")
        values.append(ed)
    if "event_time" in data and data["event_time"] is not None:
        sets.append("event_time = %s")
        values.append(clean_text(data["event_time"], 20))
    if "end_time" in data and data["end_time"] is not None:
        sets.append("end_time = %s")
        values.append(clean_text(data["end_time"], 20))
    if "venue" in data and data["venue"] is not None:
        sets.append("venue = %s")
        values.append(clean_text(data["venue"], 140))
    if "remind_days_before" in data and data["remind_days_before"] is not None:
        sets.append("remind_days_before = %s")
        values.append(max(0, min(30, int(data["remind_days_before"]))))
    if not sets:
        raise HTTPException(status_code=400, detail="Nothing to update")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            f"UPDATE calendar_events SET {', '.join(sets)} WHERE id = %s RETURNING *;",
            (*values, event_id),
        )
        updated = cur.fetchone()
        if not updated:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Calendar event not found")
        grp = ensure_and_sync_whatsapp_group(cur, updated["school_id"], updated["grade"])
        cur.execute("UPDATE calendar_events SET whatsapp_group_id = %s WHERE id = %s RETURNING *;", (grp["id"], event_id))
        updated = dict(cur.fetchone())
        conn.commit()
        return updated
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/calendar/events/{event_id}")
def delete_calendar_event(
    event_id: int,
    view: str = "management",
    session: dict = Depends(require_roles("admin", "management")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, school_id, grade, event_type, title FROM calendar_events WHERE id = %s;", (event_id,))
        ev = cur.fetchone()
        if not ev:
            raise HTTPException(status_code=404, detail="Calendar event not found")
        enforce_school_scope(session, ev["school_id"])
        cur.execute("DELETE FROM calendar_reminders WHERE event_id = %s;", (event_id,))
        cur.execute("DELETE FROM calendar_events WHERE id = %s RETURNING id;", (event_id,))
        record_activity_log(
            cur, ev["school_id"], session, "DELETE", "Calendar & Events",
            f"Deleted {ev['event_type']} '{ev['title']}' ({ev['grade']})",
            grade=ev["grade"], target_name=ev["title"], actor_view=x_actor_view,
        )
        conn.commit()
        return {"deleted": True, "id": event_id}
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/calendar/events/{event_id}/send-reminder")
def send_calendar_event_reminder(event_id: int, payload: SendReminderRequest, view: str = "management", _session: dict = Depends(require_roles("admin", "management"))):
    """Management triggers a WhatsApp Group reminder for an exam/event to the linked student & teacher group."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM calendar_events WHERE id = %s;", (event_id,))
        ev = cur.fetchone()
        if not ev:
            raise HTTPException(status_code=404, detail="Calendar event not found")
        result = dispatch_calendar_event_reminder(
            cur,
            dict(ev),
            custom_message=payload.custom_message,
            actor=clean_text(payload.actor or "School Management", 80),
        )
        conn.commit()
        return result
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/calendar/reminders/run-due")
def run_due_calendar_reminders(school_id: Optional[int] = None, grade: Optional[str] = None, view: str = "management", session: dict = Depends(require_roles("admin", "management"))):
    """Batch-dispatch WhatsApp group reminders for all due upcoming calendar events."""
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        today_date = datetime.now().date()
        if grade and grade.strip() and grade.strip().upper() != "ALL":
            cur.execute(
                "SELECT * FROM calendar_events WHERE school_id = %s AND (UPPER(grade) = 'ALL' OR grade = %s) AND COALESCE(reminder_count, 0) = 0;",
                (sid, grade.strip()),
            )
        else:
            cur.execute(
                "SELECT * FROM calendar_events WHERE school_id = %s AND COALESCE(reminder_count, 0) = 0;",
                (sid,),
            )
        dispatched = []
        for r in cur.fetchall():
            d = dict(r)
            try:
                days_until = (datetime.strptime(d["event_date"], "%Y-%m-%d").date() - today_date).days
            except Exception:
                continue
            if 0 <= days_until <= int(d.get("remind_days_before") or 1):
                dispatched.append(dispatch_calendar_event_reminder(cur, d))
        conn.commit()
        return {"dispatched_count": len(dispatched), "results": dispatched}
    finally:
        cur.close()
        conn.close()




# ---------- Hierarchical Leave Management (Student -> Teacher -> HR/Mgmt -> VP -> Principal -> Main Admin) ----------

ALLOWED_LEAVE_TYPES = ("CASUAL", "SICK", "MEDICAL", "HALF_DAY", "EXAM", "EARNED", "MATERNITY", "EMERGENCY", "OTHER")
STAFF_ANNUAL_QUOTA = {"CASUAL": 12.0, "SICK": 10.0, "MEDICAL": 15.0, "EARNED": 15.0}


def _classify_management_tier(designation: Optional[str]) -> str:
    """
    Classify a school management_members designation into strict approval tiers:
      - VICE_PRINCIPAL:  Vice Principal, Vice-Principal, VP, Assistant Principal, Deputy Principal
      - PRINCIPAL:       Principal, Headmaster, Headmistress, Head of School, Director, Correspondent, Chairman, Trustee
      - HR:              HR, HR Staff, HR Manager, HR Executive, Human Resources, People Operations
      - SUB_COORDINATOR: Sub-Coordinator, Sub Coordinator, Subject Coordinator, Academic Coordinator, Coordinator
      - MGMT_STAFF:      Admin Officer, Office Manager, Accountant, Admissions, Clerk, Management Staff, etc.
    """
    d = " ".join(str(designation or "").strip().lower().split())
    if not d:
        return "MGMT_STAFF"
    if (
        "vice principal" in d
        or "vice-principal" in d
        or "assistant principal" in d
        or "asst. principal" in d
        or "asst principal" in d
        or "deputy principal" in d
        or d in ("vp", "v.p.", "v.p")
        or re.search(r"\bvp\b", d)
    ):
        return "VICE_PRINCIPAL"
    if any(k in d for k in ("principal", "headmaster", "headmistress", "head of school", "director", "correspondent", "chairman", "trustee")):
        return "PRINCIPAL"
    if (
        d == "hr"
        or re.search(r"\bhr\b", d)
        or "human resource" in d
        or "people ops" in d
        or "people operations" in d
    ):
        return "HR"
    if (
        "sub-coordinator" in d
        or "sub coordinator" in d
        or "subcoordinator" in d
        or "subject coordinator" in d
        or "academic coordinator" in d
        or "grade coordinator" in d
        or "coordinator" in d
    ):
        return "SUB_COORDINATOR"
    return "MGMT_STAFF"


def _resolve_management_actor(cur, session: dict, school_id: Optional[int]):
    """Resolve (member_id, full_name, designation, tier) for the current management/admin session."""
    if session["role"] == "admin":
        return None, session.get("display_name") or "Main Admin", "Main Admin", "ADMIN"
    meta = session.get("meta") if isinstance(session.get("meta"), dict) else {}
    mid = session.get("subject_id") or meta.get("management_member_id")
    mg = None
    if mid:
        cur.execute("SELECT id, full_name, designation FROM management_members WHERE id = %s LIMIT 1;", (mid,))
        mg = cur.fetchone()
    if not mg and school_id is not None:
        cur.execute("SELECT id, full_name, designation FROM management_members WHERE school_id = %s ORDER BY id ASC LIMIT 1;", (school_id,))
        mg = cur.fetchone()
    if mg:
        desig = mg.get("designation") or "Principal"
        return mg["id"], mg["full_name"], desig, _classify_management_tier(desig)
    desig = meta.get("designation") or "Principal"
    return mid, session.get("display_name") or "School Management", desig, _classify_management_tier(desig)


def _resolve_teacher_actor(cur, session: dict):
    """Resolve live teacher row for a teacher session."""
    if session.get("role") != "teacher":
        return None
    tid = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
    if not tid:
        return None
    cur.execute(
        "SELECT id, school_id, full_name, subject, assigned_classes, primary_class_section, "
        "is_primary_teacher, COALESCE(is_sub_coordinator, FALSE) AS is_sub_coordinator "
        "FROM teachers WHERE id = %s LIMIT 1;",
        (int(tid),),
    )
    row = cur.fetchone()
    return dict(row) if row else None


def _is_class_teacher_for_grade(cur, school_id: int, teacher_row: Optional[dict], grade: str) -> bool:
    """Return True if teacher_row is the Class Teacher for grade (with graceful fallback when unassigned)."""
    if not teacher_row:
        return False
    g = (grade or "").strip().lower()
    if not g:
        return True
    pcs = (teacher_row.get("primary_class_section") or "").strip().lower()
    if pcs and pcs == g:
        return True
    cur.execute(
        "SELECT COUNT(*) AS cnt FROM teachers WHERE school_id = %s AND LOWER(TRIM(COALESCE(primary_class_section, ''))) = %s;",
        (school_id, g),
    )
    has_designated = int((cur.fetchone() or {}).get("cnt") or 0) > 0
    if has_designated:
        return False
    return teacher_matches_grade(teacher_row.get("assigned_classes"), grade)


def _compute_leave_days(start_str: str, end_str: str, leave_type: str) -> float:
    if not (re.fullmatch(r"\d{4}-\d{2}-\d{2}", start_str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", end_str)):
        raise HTTPException(status_code=400, detail="Start date and end date must be in YYYY-MM-DD format.")
    s_dt = datetime.strptime(start_str, "%Y-%m-%d").date()
    e_dt = datetime.strptime(end_str, "%Y-%m-%d").date()
    if e_dt < s_dt:
        raise HTTPException(status_code=400, detail="End date cannot be earlier than start date.")
    span = (e_dt - s_dt).days + 1
    if span > 180:
        raise HTTPException(status_code=400, detail="Single leave request cannot exceed 180 days.")
    if leave_type == "HALF_DAY" and span == 1:
        return 0.5
    return float(span)


def _determine_leave_hierarchy(applicant_role: str, leave_type: str, total_days: float, applicant_designation: str = ""):
    """
    Strict School Leave Approval Hierarchy (Self-approval is ALWAYS prohibited):
      - Management Staff (and Sub-Coordinator applying for self):
          * <= 3 days (incl. single-day): L1_HR (HR approval -> APPROVED)
          * > 3 days (4+ days):           L1_HR (HR approval & forward) -> L2_PRINCIPAL_VP (Principal / Vice-Principal 2nd approval)
      - HR Staff:
          * Any duration:                 L2_PRINCIPAL_VP (Principal / Vice-Principal approval -> APPROVED)
      - Teachers:
          * <= 3 days (incl. single-day): L1_SUB_COORDINATOR (Sub-Coordinator approves & forwards) -> L2_HR (HR approval -> APPROVED)
          * > 3 days (4+ days):           L1_SUB_COORDINATOR -> L2_HR -> L3_PRINCIPAL_VP (Principal / Vice-Principal 2nd approval)
      - Students:
          * <= 3 days (incl. single-day): L1_CLASS_TEACHER (Class Teacher approval -> APPROVED)
          * > 3 days (4+ days):           L1_CLASS_TEACHER (Class Teacher approves & forwards) -> L2_PRINCIPAL_VP (Principal / Vice-Principal)
      - Principal:
          * Any duration:                 L2_VICE_PRINCIPAL (Vice-Principal approves; Principal cannot self-approve)
      - Vice-Principal:
          * Any duration:                 L2_PRINCIPAL (Principal approves; Vice-Principal cannot self-approve)
    """
    over_three_days = float(total_days or 0) > 3.0

    if applicant_role == "student":
        return "L1_CLASS_TEACHER", over_three_days

    if applicant_role == "teacher":
        return "L1_SUB_COORDINATOR", over_three_days

    tier = _classify_management_tier(applicant_designation)
    if tier == "PRINCIPAL":
        return "L2_VICE_PRINCIPAL", False
    if tier == "VICE_PRINCIPAL":
        return "L2_PRINCIPAL", False
    if tier == "HR":
        return "L2_PRINCIPAL_VP", False
    # MGMT_STAFF or SUB_COORDINATOR applying for leave
    return "L1_HR", over_three_days


def _normalize_stage(stage: Optional[str]) -> str:
    """Normalize legacy stage codes gracefully into the current hierarchy stages."""
    s = str(stage or "").strip().upper()
    if s == "L1_TEACHER":
        return "L1_CLASS_TEACHER"
    if s == "L2_MANAGEMENT":
        return "L2_PRINCIPAL_VP"
    return s or "L1_HR"


def _describe_approval_chain(lr: dict) -> str:
    role = lr.get("applicant_role")
    days = float(lr.get("total_days") or 1.0)
    over_three = days > 3.0 or bool(lr.get("requires_l2"))
    if role == "student":
        return "Class Teacher → Principal / Vice-Principal" if over_three else "Class Teacher"
    if role == "teacher":
        return "Sub-Coordinator → HR → Principal / Vice-Principal" if over_three else "Sub-Coordinator → HR"
    tier = _classify_management_tier(lr.get("applicant_designation") or "")
    if tier == "PRINCIPAL":
        return "Vice-Principal"
    if tier == "VICE_PRINCIPAL":
        return "Principal"
    if tier == "HR":
        return "Principal / Vice-Principal"
    return "HR → Principal / Vice-Principal" if over_three else "HR"


STAGE_LABELS = {
    "L1_CLASS_TEACHER": "Awaiting Class Teacher",
    "L1_SUB_COORDINATOR": "Awaiting Sub-Coordinator",
    "L1_HR": "Awaiting HR Approval",
    "L2_HR": "Forwarded to HR",
    "L2_PRINCIPAL_VP": "Awaiting Principal / Vice-Principal",
    "L3_PRINCIPAL_VP": "Awaiting Principal / Vice-Principal",
    "L2_VICE_PRINCIPAL": "Awaiting Vice-Principal",
    "L2_PRINCIPAL": "Awaiting Principal",
    "L3_ADMIN": "Awaiting Main Admin",
    "COMPLETED": "Completed",
}


def _evaluate_leave_actor_permissions(
    cur,
    lr: dict,
    session: dict,
    acting_role: str,
    viewer_member_id: Optional[int],
    viewer_tier: str,
    teacher_row: Optional[dict],
) -> dict:
    """
    Single source of truth for leave approval authorization (used by both list & action endpoints).
    Enforces:
      - No one may approve their own leave (even Principal, Vice-Principal, HR, Sub-Coordinator, or Admin).
      - Exact stage-by-stage approval routing per applicant category & duration (> 3 days vs <= 3 days).
    """
    app_role = lr.get("applicant_role")
    app_id = lr.get("applicant_id")
    status = str(lr.get("status") or "PENDING").upper()
    stage = _normalize_stage(lr.get("approval_stage"))
    over_three = (float(lr.get("total_days") or 1.0) > 3.0) or bool(lr.get("requires_l2"))
    is_open = status in ("PENDING", "RECOMMENDED")

    actor_role = session["role"]
    actor_subject_id = viewer_member_id if actor_role == "management" else session.get("subject_id")

    is_self = False
    if app_id is not None and actor_subject_id is not None and actor_role == app_role:
        if int(app_id) == int(actor_subject_id):
            is_self = True
    # Also detect self if display names match within same role when IDs are absent
    if not is_self and actor_role == app_role and app_id is None:
        if (session.get("display_name") or "").strip().lower() == (lr.get("applicant_name") or "").strip().lower():
            is_self = True

    can_cancel = is_open and (is_self or actor_role == "admin")
    result = {
        "is_self": is_self,
        "can_approve": False,
        "can_reject": False,
        "can_cancel": can_cancel,
        "approve_label": "Approve",
        "next_stage": "COMPLETED",
        "next_status": "APPROVED",
        "stage_label": STAGE_LABELS.get(stage, stage),
        "approval_chain": _describe_approval_chain(lr),
        "blocked_reason": "",
    }

    if not is_open:
        result["stage_label"] = status.title()
        return result

    if is_self:
        result["blocked_reason"] = "Self-approval is not allowed. No one may approve their own leave."
        return result

    if acting_role == "student":
        result["blocked_reason"] = "Students cannot approve or reject leave requests."
        return result

    is_admin = (actor_role == "admin" and acting_role == "admin")
    is_principal = (viewer_tier == "PRINCIPAL")
    is_vp = (viewer_tier == "VICE_PRINCIPAL")
    is_hr = (viewer_tier == "HR")
    is_sub_coord_mgmt = (viewer_tier == "SUB_COORDINATOR")
    is_sub_coord_teacher = bool(teacher_row and teacher_row.get("is_sub_coordinator"))

    # Stage 1 (Student): Class Teacher
    if stage == "L1_CLASS_TEACHER":
        allowed = False
        if is_admin:
            allowed = True
        elif acting_role == "teacher" and _is_class_teacher_for_grade(cur, lr["school_id"], teacher_row, lr.get("grade") or ""):
            allowed = True
        if allowed:
            result["can_approve"] = True
            result["can_reject"] = True
            if over_three:
                result["approve_label"] = "Approve & Forward to Principal/VP"
                result["next_stage"] = "L2_PRINCIPAL_VP"
                result["next_status"] = "RECOMMENDED"
            else:
                result["approve_label"] = "Approve (Class Teacher)"
                result["next_stage"] = "COMPLETED"
                result["next_status"] = "APPROVED"
        else:
            result["blocked_reason"] = "Pending approval from the student's Class Teacher."
        return result

    # Stage 1 (Teacher): Respective Sub-Coordinator -> always forwards to HR
    if stage == "L1_SUB_COORDINATOR":
        allowed = is_admin or (acting_role == "management" and is_sub_coord_mgmt) or (acting_role == "teacher" and is_sub_coord_teacher)
        if allowed:
            result["can_approve"] = True
            result["can_reject"] = True
            result["approve_label"] = "Approve & Forward to HR"
            result["next_stage"] = "L2_HR"
            result["next_status"] = "RECOMMENDED"
        else:
            result["blocked_reason"] = "Pending approval from the respective Sub-Coordinator."
        return result

    # Stage 1 (Management Staff) or Stage 2 (Teacher after Sub-Coordinator): HR
    if stage in ("L1_HR", "L2_HR"):
        allowed = is_admin or (acting_role == "management" and is_hr)
        if allowed:
            result["can_approve"] = True
            result["can_reject"] = True
            if over_three:
                result["approve_label"] = "Approve & Forward to Principal/VP"
                result["next_stage"] = "L3_PRINCIPAL_VP" if stage == "L2_HR" else "L2_PRINCIPAL_VP"
                result["next_status"] = "RECOMMENDED"
            else:
                result["approve_label"] = "Approve (HR)"
                result["next_stage"] = "COMPLETED"
                result["next_status"] = "APPROVED"
        else:
            result["blocked_reason"] = "Pending approval from HR."
        return result

    # Stage 2/3: Principal or Vice-Principal (for HR leaves, >3d Management Staff, >3d Teacher, >3d Student)
    if stage in ("L2_PRINCIPAL_VP", "L3_PRINCIPAL_VP"):
        allowed = is_admin or (acting_role == "management" and (is_principal or is_vp))
        if allowed:
            result["can_approve"] = True
            result["can_reject"] = True
            result["approve_label"] = "Approve (Principal / VP)"
            result["next_stage"] = "COMPLETED"
            result["next_status"] = "APPROVED"
        else:
            result["blocked_reason"] = "Pending approval from the Principal or Vice-Principal."
        return result

    # Peer Approval: Principal's leave -> Strictly Vice-Principal (never self, never another Principal)
    if stage == "L2_VICE_PRINCIPAL":
        allowed = is_admin or (acting_role == "management" and is_vp)
        if allowed:
            result["can_approve"] = True
            result["can_reject"] = True
            result["approve_label"] = "Approve (Vice-Principal)"
            result["next_stage"] = "COMPLETED"
            result["next_status"] = "APPROVED"
        else:
            result["blocked_reason"] = "Principal leave requests must be approved by the Vice-Principal."
        return result

    # Peer Approval: Vice-Principal's leave -> Strictly Principal (never self, never another Vice-Principal)
    if stage == "L2_PRINCIPAL":
        allowed = is_admin or (acting_role == "management" and is_principal)
        if allowed:
            result["can_approve"] = True
            result["can_reject"] = True
            result["approve_label"] = "Approve (Principal)"
            result["next_stage"] = "COMPLETED"
            result["next_status"] = "APPROVED"
        else:
            result["blocked_reason"] = "Vice-Principal leave requests must be approved by the Principal."
        return result

    # Legacy L3_ADMIN fallback
    if stage == "L3_ADMIN":
        if is_admin:
            result["can_approve"] = True
            result["can_reject"] = True
            result["approve_label"] = "Approve (Main Admin)"
            result["next_stage"] = "COMPLETED"
            result["next_status"] = "APPROVED"
        else:
            result["blocked_reason"] = "Pending Main Admin approval."
        return result

    return result


def _sync_approved_leave_to_attendance(cur, leave_row: dict):
    """Auto-sync approved leave dates into student attendance_history or teacher_attendance_history."""
    try:
        s_dt = datetime.strptime(leave_row["start_date"], "%Y-%m-%d").date()
        e_dt = datetime.strptime(leave_row["end_date"], "%Y-%m-%d").date()
    except Exception:
        return
    span = min(31, (e_dt - s_dt).days + 1)
    today_iso = datetime.now().strftime("%Y-%m-%d")
    is_half = str(leave_row.get("leave_type") or "").upper() == "HALF_DAY"
    role = leave_row["applicant_role"]
    aid = leave_row.get("applicant_id")
    sid = leave_row["school_id"]

    if role == "student" and aid:
        att_status = "HALF-DAY" if is_half else "ABSENT"
        for offset in range(span):
            d_iso = (s_dt + timedelta(days=offset)).isoformat()
            cur.execute(
                """
                INSERT INTO attendance_history (student_id, school_id, att_date, status)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (student_id, att_date)
                DO UPDATE SET status = EXCLUDED.status;
                """,
                (aid, sid, d_iso, att_status),
            )
            if d_iso == today_iso:
                cur.execute("UPDATE students SET status = %s WHERE id = %s;", (att_status, aid))
    elif role == "teacher" and aid:
        att_status = "HALF-DAY" if is_half else "LEAVE"
        note_txt = f"Approved {leave_row.get('leave_type') or 'CASUAL'} Leave"[:240]
        for offset in range(span):
            d_iso = (s_dt + timedelta(days=offset)).isoformat()
            cur.execute(
                """
                INSERT INTO teacher_attendance_history (teacher_id, school_id, att_date, status, note)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (teacher_id, att_date)
                DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note;
                """,
                (aid, sid, d_iso, att_status, note_txt),
            )
            if d_iso == today_iso:
                cur.execute("UPDATE teachers SET status = %s WHERE id = %s;", (att_status, aid))


def _serialize_leave_row(row: dict) -> dict:
    d = dict(row)
    d["total_days"] = float(d["total_days"]) if d.get("total_days") is not None else 1.0
    d["requires_l2"] = bool(d.get("requires_l2"))
    d["applicant_designation"] = d.get("applicant_designation") or ""
    d["l2_reviewer_role"] = d.get("l2_reviewer_role") or ""
    d["l2_reviewer_name"] = d.get("l2_reviewer_name") or ""
    d["l2_action"] = d.get("l2_action") or ""
    d["l2_remarks"] = d.get("l2_remarks") or ""
    d["l2_at"] = d.get("l2_at") or ""
    if d.get("applicant_role") == "management":
        d["applicant_tier"] = _classify_management_tier(d["applicant_designation"])
    else:
        d["applicant_tier"] = str(d.get("applicant_role") or "").upper()
    return d


@app.get("/api/v1/leaves")
def list_leave_requests(
    school_id: Optional[int] = None,
    applicant_role: Optional[str] = None,
    status: Optional[str] = None,
    grade: Optional[str] = None,
    view: str = "management",
    session: dict = Depends(get_current_session),
):
    """
    Role-scoped Leave Management listing with per-row server-computed approval permissions:
      - student: only their own leave requests
      - teacher: their own leaves + student leaves (+ other teachers' leaves if flagged as Sub-Coordinator)
      - management: all student, teacher & management leaves in their school
      - admin: all leaves across all schools (or filtered by school_id)
    """
    effective_view = resolve_effective_view(view, session)
    scoped_sid = enforce_school_scope(session, school_id)

    conn = get_conn()
    cur = conn.cursor()
    try:
        clauses = ["1=1"]
        params = []
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)

        teacher_row = _resolve_teacher_actor(cur, session) if session["role"] == "teacher" else None
        is_teacher_sub_coord = bool(teacher_row and teacher_row.get("is_sub_coordinator"))

        if session["role"] != "admin":
            clauses.append("lr.school_id = %s")
            params.append(sid)
        elif school_id is not None:
            clauses.append("lr.school_id = %s")
            params.append(school_id)

        if session["role"] == "student":
            stu_id, _ = get_student_scope(cur, session)
            clauses.append("lr.applicant_role = 'student' AND lr.applicant_id = %s")
            params.append(stu_id)
        elif session["role"] == "teacher":
            t_id = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
            if is_teacher_sub_coord:
                clauses.append("lr.applicant_role IN ('student', 'teacher')")
            else:
                clauses.append("((lr.applicant_role = 'student') OR (lr.applicant_role = 'teacher' AND lr.applicant_id = %s))")
                params.append(t_id or -1)
        elif effective_view == "student":
            clauses.append("lr.applicant_role = 'student'")
        elif effective_view == "teacher":
            clauses.append("lr.applicant_role IN ('student', 'teacher')")

        if applicant_role and applicant_role.strip().lower() in ("student", "teacher", "management"):
            clauses.append("lr.applicant_role = %s")
            params.append(applicant_role.strip().lower())

        if status and status.strip().upper() in ("PENDING", "RECOMMENDED", "APPROVED", "REJECTED", "CANCELLED"):
            clauses.append("lr.status = %s")
            params.append(status.strip().upper())

        if grade and grade.strip() and grade.strip().upper() != "ALL":
            clauses.append("(lr.applicant_role != 'student' OR lr.grade = %s)")
            params.append(grade.strip())

        where_sql = " AND ".join(clauses)
        cur.execute(
            f"""
            SELECT lr.*,
                   COALESCE(sc.short_name, sc.name, 'School') AS school_name,
                   TO_CHAR(lr.created_at, 'YYYY-MM-DD HH24:MI') AS created_at_fmt
            FROM leave_requests lr
            LEFT JOIN schools sc ON sc.id = lr.school_id
            WHERE {where_sql}
            ORDER BY
                CASE lr.status WHEN 'PENDING' THEN 1 WHEN 'RECOMMENDED' THEN 2 WHEN 'APPROVED' THEN 3 WHEN 'REJECTED' THEN 4 ELSE 5 END,
                lr.created_at DESC, lr.id DESC
            LIMIT 400;
            """,
            tuple(params),
        )
        raw_leave_rows = cur.fetchall()

        viewer_member_id = session.get("subject_id")
        viewer_designation = ""
        viewer_tier = session["role"].upper()
        acting_role = session["role"]
        if session["role"] in ("admin", "management") and effective_view in ("teacher", "student"):
            acting_role = effective_view
        if session["role"] in ("management", "admin") and effective_view == "management":
            vm_id, _, v_desig, v_tier = _resolve_management_actor(cur, session, sid)
            viewer_member_id = vm_id
            viewer_designation = v_desig
            viewer_tier = v_tier
        elif session["role"] == "teacher":
            viewer_designation = "Sub-Coordinator" if is_teacher_sub_coord else ("Class Teacher" if (teacher_row and teacher_row.get("is_primary_teacher")) else "Teacher")
            viewer_tier = "SUB_COORDINATOR" if is_teacher_sub_coord else "TEACHER"

        rows = []
        for raw_r in raw_leave_rows:
            item = _serialize_leave_row(raw_r)
            perms = _evaluate_leave_actor_permissions(
                cur, item, session, acting_role, viewer_member_id, viewer_tier, teacher_row,
            )
            item.update(perms)
            rows.append(item)

        summary = {
            "total": len(rows),
            "pending": sum(1 for r in rows if r["status"] == "PENDING"),
            "recommended": sum(1 for r in rows if r["status"] == "RECOMMENDED"),
            "approved": sum(1 for r in rows if r["status"] == "APPROVED"),
            "rejected": sum(1 for r in rows if r["status"] == "REJECTED"),
            "actionable_by_me": sum(1 for r in rows if r.get("can_approve")),
            "student_pending": sum(1 for r in rows if r["applicant_role"] == "student" and r["status"] in ("PENDING", "RECOMMENDED")),
            "teacher_pending": sum(1 for r in rows if r["applicant_role"] == "teacher" and r["status"] in ("PENDING", "RECOMMENDED")),
            "management_pending": sum(1 for r in rows if r["applicant_role"] == "management" and r["status"] in ("PENDING", "RECOMMENDED")),
        }

        yr_prefix = f"{datetime.now().year}-"
        my_usage = {"CASUAL": 0.0, "SICK": 0.0, "MEDICAL": 0.0, "EARNED": 0.0, "TOTAL": 0.0}
        usage_id = viewer_member_id if session["role"] == "management" else session.get("subject_id")
        if session["role"] in ("teacher", "management") and usage_id:
            cur.execute(
                """
                SELECT leave_type, COALESCE(SUM(total_days), 0) AS used
                FROM leave_requests
                WHERE applicant_role = %s AND applicant_id = %s
                  AND status = 'APPROVED' AND start_date LIKE %s
                GROUP BY leave_type;
                """,
                (session["role"], usage_id, yr_prefix + "%"),
            )
            for u in cur.fetchall():
                lt = str(u["leave_type"] or "").upper()
                val = float(u["used"] or 0)
                if lt in my_usage:
                    my_usage[lt] = val
                my_usage["TOTAL"] += val

        return {
            "leaves": rows,
            "summary": summary,
            "quotas": STAFF_ANNUAL_QUOTA,
            "my_usage": my_usage,
            "viewer_member_id": viewer_member_id,
            "viewer_designation": viewer_designation,
            "viewer_tier": viewer_tier,
            "viewer_is_sub_coordinator": is_teacher_sub_coord or viewer_tier == "SUB_COORDINATOR",
        }
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/leaves")
def create_leave_request(
    payload: LeaveRequestCreate,
    session: dict = Depends(get_current_session),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """Submit a new Leave Request routed automatically per the strict leave approval hierarchy."""
    reason = str(payload.reason or "").strip()[:1200]
    if len(reason) < 3:
        raise HTTPException(status_code=400, detail="Please enter a reason for leave (min 3 characters).")
    leave_type = (payload.leave_type or "CASUAL").strip().upper()
    if leave_type not in ALLOWED_LEAVE_TYPES:
        leave_type = "CASUAL"
    total_days = _compute_leave_days(payload.start_date.strip(), payload.end_date.strip(), leave_type)

    sess_role = session["role"]
    if sess_role in ("student", "teacher"):
        app_role = sess_role
    elif sess_role in ("admin", "management"):
        req_role = (payload.applicant_role or (x_actor_view if x_actor_view in ("student", "teacher") else "management") or "management").strip().lower()
        app_role = req_role if req_role in ("student", "teacher", "management") else "management"
    else:
        raise HTTPException(status_code=403, detail="Unauthorized role.")

    scoped_sid = enforce_school_scope(session, payload.school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        if sid is None:
            raise HTTPException(status_code=400, detail="School not found.")

        app_id = payload.applicant_id
        app_name = clean_text(payload.applicant_name, 160)
        app_designation = clean_text(payload.applicant_designation, 80)
        grade = clean_text(payload.grade, 40)

        if app_role == "student":
            if sess_role == "student":
                stu_id, live_grade = get_student_scope(cur, session)
                app_id = stu_id
                grade = live_grade
            if app_id:
                cur.execute("SELECT id, full_name, grade, school_id FROM students WHERE id = %s;", (app_id,))
                st = cur.fetchone()
                if not st:
                    raise HTTPException(status_code=404, detail="Student not found.")
                app_name = st["full_name"]
                grade = st["grade"]
                sid = st["school_id"]
            elif not app_name:
                raise HTTPException(status_code=400, detail="Select a student for this leave request.")
            app_designation = "Student"

        elif app_role == "teacher":
            if sess_role == "teacher":
                app_id = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
            if app_id:
                cur.execute("SELECT id, full_name, primary_class_section, subject, school_id FROM teachers WHERE id = %s;", (app_id,))
                tr = cur.fetchone()
                if tr:
                    app_name = tr["full_name"]
                    grade = grade or tr.get("primary_class_section") or ""
                    sid = tr["school_id"]
                    app_designation = app_designation or (f"{tr['subject']} Teacher" if tr.get("subject") else "Teacher")
            if not app_name:
                app_name = session.get("display_name") or "Teacher"
            app_designation = app_designation or "Teacher"

        else:  # management (Principal, Vice-Principal, HR, Sub-Coordinator, Management Staff)
            mg = None
            target_mid = app_id or (session.get("subject_id") if sess_role == "management" else None)
            if target_mid:
                cur.execute("SELECT id, full_name, designation, school_id FROM management_members WHERE id = %s LIMIT 1;", (target_mid,))
                mg = cur.fetchone()
            if not mg and not app_name:
                cur.execute("SELECT id, full_name, designation, school_id FROM management_members WHERE school_id = %s ORDER BY id ASC LIMIT 1;", (sid,))
                mg = cur.fetchone()
            if mg:
                app_id = mg["id"]
                app_name = mg["full_name"]
                app_designation = app_designation or mg.get("designation") or "Management Staff"
                sid = mg["school_id"]
            else:
                app_name = app_name or session.get("display_name") or "School Management"
                app_designation = app_designation or (session.get("meta") or {}).get("designation") or "Management Staff"

        sub_tid = payload.substitute_teacher_id
        sub_tname = clean_text(payload.substitute_teacher_name, 120)
        if sub_tid and not sub_tname:
            cur.execute("SELECT full_name FROM teachers WHERE id = %s;", (sub_tid,))
            str_row = cur.fetchone()
            if str_row:
                sub_tname = str_row["full_name"]

        stage, requires_l2 = _determine_leave_hierarchy(app_role, leave_type, total_days, app_designation)

        cur.execute(
            """
            INSERT INTO leave_requests (
                school_id, applicant_role, applicant_id, applicant_name, applicant_designation, grade,
                leave_type, start_date, end_date, total_days, reason,
                substitute_teacher_id, substitute_teacher_name, handover_to, attachment_note,
                approval_stage, requires_l2, status
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'PENDING')
            RETURNING *;
            """,
            (
                sid, app_role, app_id, app_name, app_designation, grade,
                leave_type, payload.start_date.strip(), payload.end_date.strip(), total_days, reason,
                sub_tid, sub_tname, clean_text(payload.handover_to, 120), clean_text(payload.attachment_note, 240),
                stage, requires_l2,
            ),
        )
        created = _serialize_leave_row(cur.fetchone())
        created["stage_label"] = STAGE_LABELS.get(stage, stage)
        created["approval_chain"] = _describe_approval_chain(created)

        if app_role in ("student", "teacher"):
            record_activity_log(
                cur, sid, session, "ADD", "Leave Management",
                f"Applied for {leave_type} leave ({total_days} day(s): {created['start_date']} to {created['end_date']}) — {reason[:120]}",
                grade=grade,
                target_name=app_name,
                actor_view=x_actor_view,
                force_role=app_role,
                force_actor_name=app_name,
                force_actor_id=app_id,
            )
        conn.commit()
        return created
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/leaves/{leave_id}/action")
def act_on_leave_request(
    leave_id: int,
    payload: LeaveActionPayload,
    session: dict = Depends(get_current_session),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """
    Strictly enforces the multi-tier leave approval hierarchy:
      - No one may approve or reject their own leave request.
      - Management staff: <=3d HR approves; >3d HR approves & forwards -> Principal/VP approves.
      - HR staff: Principal or Vice-Principal approves.
      - Teachers: <=3d Sub-Coordinator approves & forwards -> HR approves; >3d Sub-Coordinator -> HR -> Principal/VP.
      - Students: <=3d Class Teacher approves; >3d Class Teacher approves & forwards -> Principal/VP approves.
      - Principal <-> Vice-Principal: Mutual peer approval only (neither may self-approve).
    """
    action = (payload.action or "").strip().upper()
    if action not in ("APPROVE", "RECOMMEND", "REJECT", "CANCEL"):
        raise HTTPException(status_code=400, detail="Action must be APPROVE, RECOMMEND, REJECT, or CANCEL.")
    remarks = str(payload.remarks or "").strip()[:600]
    now_fmt = datetime.now().strftime("%Y-%m-%d %I:%M %p")

    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM leave_requests WHERE id = %s;", (leave_id,))
        lr_raw = cur.fetchone()
        if not lr_raw:
            raise HTTPException(status_code=404, detail="Leave request not found.")
        enforce_school_scope(session, lr_raw["school_id"])
        lr = _serialize_leave_row(lr_raw)

        if lr["status"] in ("APPROVED", "REJECTED", "CANCELLED"):
            raise HTTPException(status_code=400, detail=f"Leave request is already {lr['status']}.")

        actor_role = session["role"]
        acting_role = actor_role
        if actor_role in ("admin", "management") and (x_actor_view or "").strip().lower() in ("teacher", "student"):
            acting_role = x_actor_view.strip().lower()

        teacher_row = _resolve_teacher_actor(cur, session) if actor_role == "teacher" else None
        viewer_member_id = session.get("subject_id")
        viewer_tier = actor_role.upper()
        reviewer_label = session.get("display_name") or acting_role.title()

        if actor_role in ("management", "admin") and acting_role in ("management", "admin"):
            vm_id, vm_name, vm_desig, vm_tier = _resolve_management_actor(cur, session, lr["school_id"])
            viewer_member_id = vm_id
            viewer_tier = vm_tier
            reviewer_label = f"{vm_name} ({vm_desig})" if vm_desig and vm_desig != vm_name else vm_name
        elif actor_role == "teacher" and teacher_row:
            t_role_lbl = "Sub-Coordinator" if teacher_row.get("is_sub_coordinator") else "Class Teacher"
            viewer_tier = "SUB_COORDINATOR" if teacher_row.get("is_sub_coordinator") else "TEACHER"
            reviewer_label = f"{teacher_row['full_name']} ({t_role_lbl})"

        perms = _evaluate_leave_actor_permissions(
            cur, lr, session, acting_role, viewer_member_id, viewer_tier, teacher_row,
        )
        app_role = lr["applicant_role"]
        stage = _normalize_stage(lr["approval_stage"])

        # 1. CANCEL by applicant (or Main Admin)
        if action == "CANCEL":
            if not perms["can_cancel"]:
                raise HTTPException(status_code=403, detail="Only the applicant can cancel this pending leave request.")
            cur.execute(
                """
                UPDATE leave_requests
                SET status = 'CANCELLED', approval_stage = 'COMPLETED',
                    final_reviewer_role = %s, final_reviewer_name = %s, final_remarks = %s, final_at = %s,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = %s RETURNING *;
                """,
                (acting_role, reviewer_label, remarks or "Cancelled by applicant", now_fmt, leave_id),
            )
            updated = _serialize_leave_row(cur.fetchone())
            if app_role in ("student", "teacher"):
                record_activity_log(
                    cur, lr["school_id"], session, "DELETE", "Leave Management",
                    f"Cancelled {lr['leave_type']} leave ({lr['start_date']} to {lr['end_date']}) for {lr['applicant_name']}",
                    grade=lr["grade"], target_name=lr["applicant_name"], actor_view=x_actor_view,
                )
            conn.commit()
            return updated

        # 2. Enforce strict self-approval ban & stage authorization
        if perms["is_self"]:
            raise HTTPException(status_code=403, detail="Self-approval is strictly prohibited. No one may approve their own leave request.")

        if action == "REJECT" and not perms["can_reject"]:
            raise HTTPException(status_code=403, detail=perms["blocked_reason"] or "You are not authorized to reject this leave request at its current stage.")

        if action in ("APPROVE", "RECOMMEND") and not perms["can_approve"]:
            raise HTTPException(status_code=403, detail=perms["blocked_reason"] or "You are not authorized to approve this leave request at its current stage.")

        sub_tid = payload.substitute_teacher_id if payload.substitute_teacher_id is not None else lr.get("substitute_teacher_id")
        sub_tname = payload.substitute_teacher_name if payload.substitute_teacher_name is not None else lr.get("substitute_teacher_name", "")
        if sub_tid and not sub_tname:
            cur.execute("SELECT full_name FROM teachers WHERE id = %s;", (sub_tid,))
            sr = cur.fetchone()
            if sr:
                sub_tname = sr["full_name"]

        # 3. Handle REJECT at any authorized stage
        if action == "REJECT":
            cur.execute(
                """
                UPDATE leave_requests
                SET status = 'REJECTED', approval_stage = 'COMPLETED',
                    substitute_teacher_id = %s, substitute_teacher_name = %s,
                    final_reviewer_role = %s, final_reviewer_name = %s, final_remarks = %s, final_at = %s,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = %s RETURNING *;
                """,
                (sub_tid, sub_tname, viewer_tier.lower(), reviewer_label, remarks, now_fmt, leave_id),
            )
            updated = _serialize_leave_row(cur.fetchone())
            record_activity_log(
                cur, lr["school_id"], session, "UPDATE", "Leave Management",
                f"Rejected {lr['leave_type']} leave for {lr['applicant_name']} ({lr['start_date']} to {lr['end_date']}){': ' + remarks if remarks else ''}",
                grade=lr["grade"], target_name=lr["applicant_name"], actor_view=x_actor_view,
            )
            conn.commit()
            return updated

        # 4. Handle APPROVE / FORWARD progression through exact hierarchy stages
        next_stage = perms["next_stage"]
        next_status = perms["next_status"]

        if next_status == "RECOMMENDED":
            # Intermediate approval & forward step
            if stage in ("L1_CLASS_TEACHER", "L1_SUB_COORDINATOR", "L1_HR"):
                default_rem = f"Approved by {reviewer_label}; forwarded to {STAGE_LABELS.get(next_stage, next_stage)}"
                cur.execute(
                    """
                    UPDATE leave_requests
                    SET status = 'RECOMMENDED', approval_stage = %s,
                        substitute_teacher_id = %s, substitute_teacher_name = %s,
                        l1_reviewer_role = %s, l1_reviewer_name = %s, l1_action = 'APPROVED_FORWARDED',
                        l1_remarks = %s, l1_at = %s,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = %s RETURNING *;
                    """,
                    (next_stage, sub_tid, sub_tname, viewer_tier.lower(), reviewer_label, remarks or default_rem, now_fmt, leave_id),
                )
            else:
                # Stage 2 intermediate forward (e.g., Teacher > 3 days: HR forwards to Principal/VP)
                default_rem = f"Reviewed by {reviewer_label}; forwarded to {STAGE_LABELS.get(next_stage, next_stage)}"
                cur.execute(
                    """
                    UPDATE leave_requests
                    SET status = 'RECOMMENDED', approval_stage = %s,
                        substitute_teacher_id = %s, substitute_teacher_name = %s,
                        l2_reviewer_role = %s, l2_reviewer_name = %s, l2_action = 'APPROVED_FORWARDED',
                        l2_remarks = %s, l2_at = %s,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = %s RETURNING *;
                    """,
                    (next_stage, sub_tid, sub_tname, viewer_tier.lower(), reviewer_label, remarks or default_rem, now_fmt, leave_id),
                )
            updated = _serialize_leave_row(cur.fetchone())
            record_activity_log(
                cur, lr["school_id"], session, "UPDATE", "Leave Management",
                f"Approved & forwarded {lr['leave_type']} leave ({lr['total_days']}d) for {lr['applicant_name']} -> {STAGE_LABELS.get(next_stage, next_stage)}",
                grade=lr["grade"], target_name=lr["applicant_name"], actor_view=x_actor_view,
            )
            conn.commit()
            return updated

        # Final Approval -> APPROVED & COMPLETED + Auto-sync to Attendance
        cur.execute(
            """
            UPDATE leave_requests
            SET status = 'APPROVED', approval_stage = 'COMPLETED',
                substitute_teacher_id = %s, substitute_teacher_name = %s,
                final_reviewer_role = %s, final_reviewer_name = %s, final_remarks = %s, final_at = %s,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = %s RETURNING *;
            """,
            (sub_tid, sub_tname, viewer_tier.lower(), reviewer_label, remarks, now_fmt, leave_id),
        )
        updated = _serialize_leave_row(cur.fetchone())
        _sync_approved_leave_to_attendance(cur, updated)
        record_activity_log(
            cur, lr["school_id"], session, "UPDATE", "Leave Management",
            f"Final approval granted for {lr['leave_type']} leave ({lr['total_days']}d: {lr['start_date']} to {lr['end_date']}) for {lr['applicant_name']}",
            grade=lr["grade"], target_name=lr["applicant_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return updated
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/leaves/{leave_id}")
def delete_leave_request(
    leave_id: int,
    session: dict = Depends(get_current_session),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM leave_requests WHERE id = %s;", (leave_id,))
        lr = cur.fetchone()
        if not lr:
            raise HTTPException(status_code=404, detail="Leave request not found.")
        enforce_school_scope(session, lr["school_id"])
        is_owner_pending = (
            session["role"] == lr["applicant_role"]
            and session.get("subject_id")
            and int(session["subject_id"]) == int(lr["applicant_id"] or -1)
            and lr["status"] == "PENDING"
        )
        if session["role"] not in ("admin", "management") and not is_owner_pending:
            raise HTTPException(status_code=403, detail="Forbidden: cannot delete this leave request.")
        cur.execute("DELETE FROM leave_requests WHERE id = %s;", (leave_id,))
        if lr["applicant_role"] in ("student", "teacher"):
            record_activity_log(
                cur, lr["school_id"], session, "DELETE", "Leave Management",
                f"Deleted {lr['leave_type']} leave request ({lr['start_date']} to {lr['end_date']}) for {lr['applicant_name']}",
                grade=lr["grade"], target_name=lr["applicant_name"], actor_view=x_actor_view,
            )
        conn.commit()
        return {"deleted": True, "id": leave_id}
    finally:
        cur.close()
        conn.close()


# ---------- Teacher Weekly Schedule / Timetable (Mon-Sat) ----------

SCHEDULE_DAYS = ("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY")
SCHEDULE_SLOT_TYPES = ("CLASS", "LAB", "FREE", "DUTY", "ACTIVITY", "SUBSTITUTION")
DEFAULT_PERIOD_TIMINGS = [
    {"period_no": 1, "start_time": "09:00", "end_time": "09:45"},
    {"period_no": 2, "start_time": "09:45", "end_time": "10:30"},
    {"period_no": 3, "start_time": "10:45", "end_time": "11:30"},
    {"period_no": 4, "start_time": "11:30", "end_time": "12:15"},
    {"period_no": 5, "start_time": "13:00", "end_time": "13:45"},
    {"period_no": 6, "start_time": "13:45", "end_time": "14:30"},
    {"period_no": 7, "start_time": "14:30", "end_time": "15:15"},
    {"period_no": 8, "start_time": "15:15", "end_time": "16:00"},
]


def _default_timing_for_period(period_no: int):
    for item in DEFAULT_PERIOD_TIMINGS:
        if item["period_no"] == period_no:
            return item["start_time"], item["end_time"]
    return "", ""


def _seed_schedule_for_teacher(cur, school_id: int, teacher_row: dict, overwrite: bool = False, actor_role: str = "system", actor_name: str = "Auto-Seeded"):
    tid = teacher_row["id"]
    if overwrite:
        cur.execute("DELETE FROM teacher_schedules WHERE school_id = %s AND teacher_id = %s;", (school_id, tid))
    else:
        cur.execute("SELECT COUNT(*) AS cnt FROM teacher_schedules WHERE school_id = %s AND teacher_id = %s;", (school_id, tid))
        if int(cur.fetchone()["cnt"] or 0) > 0:
            return 0

    raw_classes = [c.strip() for c in re.split(r"[,;/]+", str(teacher_row.get("assigned_classes") or "")) if c.strip()]
    primary_cls = str(teacher_row.get("primary_class_section") or "").strip()
    if primary_cls and primary_cls not in raw_classes:
        raw_classes.insert(0, primary_cls)
    if not raw_classes:
        raw_classes = ["5-A", "6-A", "7-A"]
    subj = str(teacher_row.get("subject") or "General").strip() or "General"

    offset = int(tid) % max(1, len(raw_classes))
    inserted = 0
    for d_idx, day in enumerate(SCHEDULE_DAYS):
        max_p = 4 if day == "SATURDAY" else 6
        free_period = ((d_idx + int(tid)) % max_p) + 1
        for p_no in range(1, max_p + 1):
            st, et = _default_timing_for_period(p_no)
            if p_no == free_period:
                slot_type = "FREE"
                grade_val = ""
                sub_val = "Prep / Correction"
                room_val = "Staff Room"
                notes_val = "Lesson planning & notebook correction"
            else:
                cls_val = raw_classes[(d_idx + p_no + offset) % len(raw_classes)]
                is_lab = ("science" in subj.lower() or "computer" in subj.lower()) and (p_no == 5 and d_idx in (1, 3))
                is_act = (day == "SATURDAY" and p_no == 4)
                if is_act:
                    slot_type = "ACTIVITY"
                    grade_val = cls_val
                    sub_val = "Club / Co-Curricular"
                    room_val = "Activity Hall"
                    notes_val = "Saturday holistic activity period"
                elif is_lab:
                    slot_type = "LAB"
                    grade_val = cls_val
                    sub_val = f"{subj} Lab"[:100]
                    room_val = "School Lab"
                    notes_val = "Hands-on practical session"
                else:
                    slot_type = "CLASS"
                    grade_val = cls_val
                    sub_val = subj[:100]
                    room_val = f"Room {cls_val}"[:60]
                    notes_val = ""
            cur.execute(
                """
                INSERT INTO teacher_schedules (
                    school_id, teacher_id, day_of_week, period_no, start_time, end_time,
                    grade, subject, room, slot_type, notes, updated_by_role, updated_by_name, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, CURRENT_TIMESTAMP)
                ON CONFLICT (school_id, teacher_id, day_of_week, period_no) DO NOTHING;
                """,
                (school_id, tid, day, p_no, st, et, grade_val, sub_val, room_val, slot_type, notes_val, clean_text(actor_role, 20), clean_text(actor_name, 160)),
            )
            inserted += 1
    return inserted


def seed_default_teacher_schedules(cur, school_id: int):
    """Ensure every teacher in a school has a starter Mon-Sat weekly schedule if none exists."""
    cur.execute("SELECT id, full_name, subject, assigned_classes, primary_class_section FROM teachers WHERE school_id = %s ORDER BY id ASC;", (school_id,))
    for tr in cur.fetchall():
        _seed_schedule_for_teacher(cur, school_id, dict(tr), overwrite=False)


def _normalize_day_of_week(raw: Optional[str]) -> str:
    d = str(raw or "").strip().upper()
    aliases = {
        "MON": "MONDAY", "TUE": "TUESDAY", "TUES": "TUESDAY", "WED": "WEDNESDAY",
        "THU": "THURSDAY", "THUR": "THURSDAY", "THURS": "THURSDAY",
        "FRI": "FRIDAY", "SAT": "SATURDAY",
    }
    d = aliases.get(d, d)
    if d not in SCHEDULE_DAYS:
        raise HTTPException(status_code=400, detail="day_of_week must be MONDAY through SATURDAY.")
    return d


def _normalize_slot_type(raw: Optional[str]) -> str:
    st = str(raw or "CLASS").strip().upper()
    return st if st in SCHEDULE_SLOT_TYPES else "CLASS"


@app.get("/api/v1/teacher-schedules")
def get_teacher_weekly_schedule(
    school_id: Optional[int] = None,
    teacher_id: Optional[int] = None,
    grade: Optional[str] = None,
    day_of_week: Optional[str] = None,
    view: str = "management",
    session: dict = Depends(get_current_session),
):
    """
    Fetch Weekly Schedule (Mon-Sat timetable):
      - Teacher session: locked strictly to the logged-in teacher's own weekly schedule + substitution duties.
      - Management / Admin: can view any teacher's weekly schedule (or preview Teacher View).
      - Student: restricted unless Management explicitly grants view access.
    """
    scoped_sid = enforce_school_scope(session, school_id)

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        if sid is None:
            return {"slots": [], "teachers": [], "days": list(SCHEDULE_DAYS), "periods": DEFAULT_PERIOD_TIMINGS, "substitutions": [], "summary": {}}

        if session["role"] == "student":
            perms = get_school_permissions(cur, sid)
            if perms.get("student", {}).get("sections", {}).get("schedule", "none") == "none":
                raise HTTPException(status_code=403, detail="Forbidden: Teacher weekly schedule is not visible to students.")

        cur.execute(
            "SELECT id, emp_code, full_name, subject, assigned_classes, primary_class_section "
            "FROM teachers WHERE school_id = %s ORDER BY emp_code ASC, id ASC;",
            (sid,),
        )
        all_teachers = [dict(r) for r in cur.fetchall()]

        target_tid = teacher_id
        if session["role"] == "teacher":
            target_tid = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
            if not target_tid and all_teachers:
                target_tid = all_teachers[0]["id"]
        elif target_tid is None and all_teachers:
            target_tid = all_teachers[0]["id"]

        clauses = ["ts.school_id = %s"]
        params = [sid]
        if target_tid is not None:
            clauses.append("ts.teacher_id = %s")
            params.append(int(target_tid))
        if grade and grade.strip() and grade.strip().upper() != "ALL":
            clauses.append("ts.grade = %s")
            params.append(grade.strip())
        if day_of_week and day_of_week.strip() and day_of_week.strip().upper() != "ALL":
            clauses.append("ts.day_of_week = %s")
            params.append(_normalize_day_of_week(day_of_week))

        cur.execute(
            f"""
            SELECT ts.*,
                   TO_CHAR(ts.updated_at, 'YYYY-MM-DD HH24:MI:SS') AS updated_at_fmt,
                   t.full_name AS teacher_name,
                   t.emp_code AS teacher_emp_code,
                   t.subject AS teacher_subject
            FROM teacher_schedules ts
            JOIN teachers t ON t.id = ts.teacher_id
            WHERE {' AND '.join(clauses)}
            ORDER BY
                CASE ts.day_of_week
                    WHEN 'MONDAY' THEN 1 WHEN 'TUESDAY' THEN 2 WHEN 'WEDNESDAY' THEN 3
                    WHEN 'THURSDAY' THEN 4 WHEN 'FRIDAY' THEN 5 WHEN 'SATURDAY' THEN 6 ELSE 7
                END,
                ts.period_no ASC, ts.id ASC;
            """,
            tuple(params),
        )
        slots = [dict(r) for r in cur.fetchall()]

        cur.execute("SELECT short_name, name FROM schools WHERE id = %s;", (sid,))
        sc_meta = cur.fetchone()
        school_name = (sc_meta["short_name"] or sc_meta["name"]) if sc_meta else "School"
        cur.execute("SELECT label FROM classes WHERE school_id = %s ORDER BY grade_num ASC, section ASC;", (sid,))
        school_classes = [r["label"] for r in cur.fetchall()] or [f"{i}-A" for i in range(1, 11)]

        teacher_loads = []
        if session["role"] in ("admin", "management"):
            cur.execute(
                """
                SELECT t.id AS teacher_id, t.emp_code, t.full_name, t.subject,
                       COUNT(ts.id) AS total_slots,
                       COALESCE(SUM(CASE WHEN ts.slot_type != 'FREE' THEN 1 ELSE 0 END), 0) AS teaching_periods,
                       COALESCE(SUM(CASE WHEN ts.slot_type = 'FREE' THEN 1 ELSE 0 END), 0) AS free_periods,
                       TO_CHAR(MAX(ts.updated_at), 'YYYY-MM-DD HH24:MI') AS last_updated_at
                FROM teachers t
                LEFT JOIN teacher_schedules ts ON ts.teacher_id = t.id AND ts.school_id = %s
                WHERE t.school_id = %s
                GROUP BY t.id, t.emp_code, t.full_name, t.subject
                ORDER BY t.emp_code ASC, t.id ASC;
                """,
                (sid, sid),
            )
            teacher_loads = [
                {
                    **dict(r),
                    "total_slots": int(r["total_slots"] or 0),
                    "teaching_periods": int(r["teaching_periods"] or 0),
                    "free_periods": int(r["free_periods"] or 0),
                }
                for r in cur.fetchall()
            ]

        latest_row = None
        if target_tid is not None:
            cur.execute(
                """
                SELECT TO_CHAR(updated_at, 'YYYY-MM-DD HH24:MI:SS') AS updated_at_fmt,
                       COALESCE(updated_by_role, 'system') AS updated_by_role,
                       COALESCE(updated_by_name, '') AS updated_by_name
                FROM teacher_schedules
                WHERE school_id = %s AND teacher_id = %s
                ORDER BY updated_at DESC NULLS LAST, id DESC
                LIMIT 1;
                """,
                (sid, int(target_tid)),
            )
            latest_row = cur.fetchone()

        substitutions = []
        if target_tid is not None:
            today_dt = datetime.now().date()
            week_start = (today_dt - timedelta(days=today_dt.weekday())).isoformat()
            week_end = (today_dt + timedelta(days=14)).isoformat()
            cur.execute(
                """
                SELECT id, applicant_name AS absent_teacher_name, grade, leave_type, start_date, end_date, total_days, reason
                FROM leave_requests
                WHERE school_id = %s AND applicant_role = 'teacher'
                  AND substitute_teacher_id = %s AND status = 'APPROVED'
                  AND end_date >= %s AND start_date <= %s
                ORDER BY start_date ASC;
                """,
                (sid, int(target_tid), week_start, week_end),
            )
            substitutions = [dict(r) for r in cur.fetchall()]

        today_day = datetime.now().strftime("%A").upper()
        teaching_slots = [s for s in slots if s.get("slot_type") != "FREE"]
        free_slots = [s for s in slots if s.get("slot_type") == "FREE"]
        today_slots = [s for s in teaching_slots if s.get("day_of_week") == today_day]
        unique_classes = sorted({s["grade"] for s in teaching_slots if (s.get("grade") or "").strip()})

        active_teacher = next((t for t in all_teachers if target_tid is not None and int(t["id"]) == int(target_tid)), None)

        return {
            "school_id": sid,
            "school_name": school_name,
            "classes": school_classes,
            "active_teacher": active_teacher,
            "teachers": all_teachers if session["role"] in ("admin", "management") else ([active_teacher] if active_teacher else []),
            "teacher_loads": teacher_loads,
            "days": list(SCHEDULE_DAYS),
            "periods": DEFAULT_PERIOD_TIMINGS,
            "today_day": today_day if today_day in SCHEDULE_DAYS else "MONDAY",
            "last_updated_at": latest_row["updated_at_fmt"] if latest_row else "",
            "last_updated_by_role": latest_row["updated_by_role"] if latest_row else "",
            "last_updated_by_name": latest_row["updated_by_name"] if latest_row else "",
            "slots": slots,
            "substitutions": substitutions,
            "summary": {
                "total_slots": len(slots),
                "teaching_periods": len(teaching_slots),
                "free_periods": len(free_slots),
                "today_periods": len(today_slots),
                "classes_covered": unique_classes,
                "substitution_count": len(substitutions),
            },
        }
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/teacher-schedules")
def upsert_teacher_schedule_slot(
    payload: TeacherScheduleSlotUpsert,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """Create or update a period slot in a teacher's weekly schedule (checks for class double-booking)."""
    day = _normalize_day_of_week(payload.day_of_week)
    p_no = int(payload.period_no or 1)
    if not (1 <= p_no <= 10):
        raise HTTPException(status_code=400, detail="Period number must be between 1 and 10.")
    slot_type = _normalize_slot_type(payload.slot_type)
    def_st, def_et = _default_timing_for_period(p_no)
    start_time = clean_text(payload.start_time, 15) or def_st
    end_time = clean_text(payload.end_time, 15) or def_et
    grade = clean_text(payload.grade, 40)
    subject = clean_text(payload.subject, 100)
    room = clean_text(payload.room, 60)
    notes = clean_text(payload.notes, 240)

    if slot_type == "FREE":
        subject = subject or "Prep / Free Period"
        room = room or "Staff Room"
        grade = ""
    elif not subject:
        raise HTTPException(status_code=400, detail="Subject or activity title is required.")

    scoped_sid = enforce_school_scope(session, payload.school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, school_id, full_name FROM teachers WHERE id = %s;", (payload.teacher_id,))
        tr = cur.fetchone()
        if not tr:
            raise HTTPException(status_code=404, detail="Teacher not found.")
        sid = scoped_sid if scoped_sid is not None else tr["school_id"]
        enforce_school_scope(session, tr["school_id"])

        if session["role"] == "teacher":
            my_tid = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
            perms = get_school_permissions(cur, sid)
            if perms.get("teacher", {}).get("sections", {}).get("schedule", "view") != "edit" or int(my_tid or -1) != int(payload.teacher_id):
                raise HTTPException(status_code=403, detail="Only School Management can edit teacher schedules.")

        if slot_type in ("CLASS", "LAB") and grade:
            cur.execute(
                """
                SELECT ts.id, t.full_name AS other_teacher, ts.subject
                FROM teacher_schedules ts
                JOIN teachers t ON t.id = ts.teacher_id
                WHERE ts.school_id = %s AND ts.day_of_week = %s AND ts.period_no = %s
                  AND ts.grade = %s AND ts.slot_type IN ('CLASS', 'LAB')
                  AND ts.teacher_id != %s
                LIMIT 1;
                """,
                (sid, day, p_no, grade, payload.teacher_id),
            )
            clash = cur.fetchone()
            if clash:
                raise HTTPException(
                    status_code=409,
                    detail=f"Schedule clash: Class {grade} already has {clash['subject']} with {clash['other_teacher']} on {day.title()} Period {p_no}.",
                )

        actor_role_val = clean_text(session.get("role") or "management", 20)
        actor_name_val = clean_text(session.get("display_name") or actor_role_val.title(), 160)
        cur.execute(
            """
            INSERT INTO teacher_schedules (
                school_id, teacher_id, day_of_week, period_no, start_time, end_time,
                grade, subject, room, slot_type, notes, updated_by_role, updated_by_name, updated_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, CURRENT_TIMESTAMP)
            ON CONFLICT (school_id, teacher_id, day_of_week, period_no)
            DO UPDATE SET
                start_time = EXCLUDED.start_time,
                end_time = EXCLUDED.end_time,
                grade = EXCLUDED.grade,
                subject = EXCLUDED.subject,
                room = EXCLUDED.room,
                slot_type = EXCLUDED.slot_type,
                notes = EXCLUDED.notes,
                updated_by_role = EXCLUDED.updated_by_role,
                updated_by_name = EXCLUDED.updated_by_name,
                updated_at = CURRENT_TIMESTAMP
            RETURNING *;
            """,
            (sid, payload.teacher_id, day, p_no, start_time, end_time, grade, subject, room, slot_type, notes, actor_role_val, actor_name_val),
        )
        saved = dict(cur.fetchone())
        record_activity_log(
            cur, sid, session, "UPDATE", "Weekly Schedule",
            f"Saved {day.title()} Period {p_no} ({subject}{f' — Class {grade}' if grade else ''}) for {tr['full_name']}",
            grade=grade, target_name=tr["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return saved
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/teacher-schedules/import-template.csv")
def download_teacher_schedule_import_template(
    school_id: Optional[int] = None,
    teacher_id: Optional[int] = None,
    scope: str = "teacher",
    session: dict = Depends(require_roles("admin", "management", "teacher")),
):
    """Download a pre-filled CSV template for bulk teacher weekly schedule import."""
    scoped_sid = enforce_school_scope(session, school_id)
    clean_scope = (scope or "teacher").strip().lower()
    if session["role"] == "teacher":
        clean_scope = "teacher"

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        cur.execute(
            "SELECT id, emp_code, full_name, subject, assigned_classes FROM teachers WHERE school_id = %s ORDER BY emp_code ASC, id ASC;",
            (sid,),
        )
        teachers = cur.fetchall()

        target_teachers = teachers
        if clean_scope != "all":
            tid = teacher_id
            if session["role"] == "teacher":
                tid = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
            if tid is not None:
                target_teachers = [t for t in teachers if int(t["id"]) == int(tid)]
            elif teachers:
                target_teachers = [teachers[0]]

        buf = io.StringIO()
        buf.write("\ufeff")
        writer = csv.writer(buf)
        writer.writerow([
            "emp_code", "teacher_name", "day_of_week", "period_no",
            "start_time", "end_time", "grade", "subject", "room", "slot_type", "notes",
        ])

        wrote_rows = 0
        for tr in target_teachers:
            cur.execute(
                """
                SELECT day_of_week, period_no, start_time, end_time, grade, subject, room, slot_type, notes
                FROM teacher_schedules
                WHERE school_id = %s AND teacher_id = %s
                ORDER BY CASE day_of_week
                    WHEN 'MONDAY' THEN 1 WHEN 'TUESDAY' THEN 2 WHEN 'WEDNESDAY' THEN 3
                    WHEN 'THURSDAY' THEN 4 WHEN 'FRIDAY' THEN 5 WHEN 'SATURDAY' THEN 6 ELSE 7 END,
                    period_no ASC;
                """,
                (sid, tr["id"]),
            )
            slots = cur.fetchall()
            for sl in slots:
                writer.writerow([
                    tr["emp_code"],
                    tr["full_name"],
                    sl["day_of_week"],
                    sl["period_no"],
                    sl["start_time"],
                    sl["end_time"],
                    sl["grade"],
                    sl["subject"],
                    sl["room"],
                    sl["slot_type"],
                    sl["notes"],
                ])
                wrote_rows += 1

        if wrote_rows == 0:
            sample_code = target_teachers[0]["emp_code"] if target_teachers else "T-01"
            sample_name = target_teachers[0]["full_name"] if target_teachers else "Meenakshi Rao"
            writer.writerow([sample_code, sample_name, "MONDAY", 1, "09:00", "09:45", "5-A", "Mathematics", "Room 5-A", "CLASS", ""])
            writer.writerow([sample_code, sample_name, "MONDAY", 2, "09:45", "10:30", "6-A", "Mathematics", "Room 6-A", "CLASS", ""])
            writer.writerow([sample_code, sample_name, "MONDAY", 3, "10:45", "11:30", "", "Prep / Free Period", "Staff Room", "FREE", ""])

        buf.seek(0)
        suffix = "all_faculty" if clean_scope == "all" else (re.sub(r"[^A-Za-z0-9_-]+", "_", target_teachers[0]["emp_code"]) if target_teachers else "teacher")
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f"attachment; filename=teacher_schedule_template_{suffix}.csv"},
        )
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/teacher-schedules/bulk-import")
def bulk_import_teacher_schedules(
    payload: BulkScheduleCsvImportPayload,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """
    Bulk import or upsert teacher weekly schedule slots (Mon-Sat, P1-P10) from CSV.
    Checks class double-booking conflicts across faculty and runs each row inside a SAVEPOINT.
    """
    scoped_sid = enforce_school_scope(session, payload.school_id)
    _, rows = _parse_bulk_csv(payload.csv_text)

    conn = get_conn()
    cur = conn.cursor()
    inserted_cnt = 0
    updated_cnt = 0
    skipped_cnt = 0
    cleared_cnt = 0
    errors = []
    touched_teachers = set()
    cleared_teachers = set()

    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        if sid is None:
            raise HTTPException(status_code=400, detail="School not found")

        my_teacher_id = None
        if session["role"] == "teacher":
            perms = get_school_permissions(cur, sid)
            if perms.get("teacher", {}).get("sections", {}).get("schedule", "view") != "edit":
                raise HTTPException(status_code=403, detail="Forbidden: Teachers have read-only access to schedules.")
            my_teacher_id = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
            if not my_teacher_id:
                raise HTTPException(status_code=403, detail="Teacher account is not linked to a faculty profile.")

        cur.execute(
            "SELECT id, emp_code, full_name FROM teachers WHERE school_id = %s ORDER BY id ASC;",
            (sid,),
        )
        all_teachers = cur.fetchall()
        tr_by_id = {int(t["id"]): t for t in all_teachers}
        tr_by_code = {str(t["emp_code"] or "").strip().lower(): t for t in all_teachers if (t["emp_code"] or "").strip()}
        tr_by_name = {str(t["full_name"] or "").strip().lower(): t for t in all_teachers if (t["full_name"] or "").strip()}

        default_tr = None
        if my_teacher_id is not None:
            default_tr = tr_by_id.get(int(my_teacher_id))
        elif payload.default_teacher_id is not None:
            default_tr = tr_by_id.get(int(payload.default_teacher_id))

        actor_role = session.get("role", "management")
        actor_name = session.get("display_name") or actor_role.title()

        for row_num, r in rows:
            emp_raw = _pick_csv_val(r, ("emp_code", "employee_code", "teacher_code", "staff_code", "code"))
            tname_raw = _pick_csv_val(r, ("teacher_name", "full_name", "teacher", "faculty_name", "name"))
            day_raw = _pick_csv_val(r, ("day_of_week", "day", "weekday"))
            period_raw = _pick_csv_val(r, ("period_no", "period", "slot", "period_number"))

            tr = None
            if emp_raw:
                tr = tr_by_code.get(emp_raw.strip().lower())
            if not tr and tname_raw:
                tr = tr_by_name.get(tname_raw.strip().lower())
            if not tr and not emp_raw and not tname_raw and default_tr:
                tr = default_tr

            if not tr:
                skipped_cnt += 1
                ident_lbl = emp_raw or tname_raw or f"Row {row_num}"
                errors.append({"row": row_num, "identifier": ident_lbl, "error": f"Teacher '{ident_lbl}' not found in school faculty"})
                continue

            if my_teacher_id is not None and int(tr["id"]) != int(my_teacher_id):
                skipped_cnt += 1
                errors.append({"row": row_num, "identifier": f"{tr['emp_code']} ({tr['full_name']})", "error": "Teachers can only import slots into their own weekly schedule"})
                continue

            cur.execute("SAVEPOINT sp_sch_import;")
            try:
                day = _normalize_day_of_week(day_raw)
                p_no = _parse_csv_period_no(period_raw)
                slot_type = _normalize_slot_type(_pick_csv_val(r, ("slot_type", "type", "category")) or "CLASS")
                def_st, def_et = _default_timing_for_period(p_no)
                start_time = clean_text(_pick_csv_val(r, ("start_time", "start", "from_time")), 15) or def_st
                end_time = clean_text(_pick_csv_val(r, ("end_time", "end", "to_time")), 15) or def_et
                grade = clean_text(_pick_csv_val(r, ("grade", "class", "class_section", "section")), 40)
                subject = clean_text(_pick_csv_val(r, ("subject", "activity", "title")), 100)
                room = clean_text(_pick_csv_val(r, ("room", "classroom", "venue")), 60)
                notes = clean_text(_pick_csv_val(r, ("notes", "note", "remarks")), 240)

                if slot_type == "FREE":
                    subject = subject or "Prep / Free Period"
                    room = room or "Staff Room"
                    grade = ""
                elif not subject:
                    raise ValueError("Missing subject or activity title")

                # Optional clear-before-import once per affected teacher
                if payload.clear_before_import and tr["id"] not in cleared_teachers:
                    cur.execute(
                        "DELETE FROM teacher_schedules WHERE school_id = %s AND teacher_id = %s;",
                        (sid, tr["id"]),
                    )
                    cleared_cnt += cur.rowcount
                    cleared_teachers.add(tr["id"])

                # Class double-booking guard for CLASS / LAB slots
                if grade and slot_type in ("CLASS", "LAB"):
                    cur.execute(
                        """
                        SELECT ts.id, t.full_name AS other_teacher
                        FROM teacher_schedules ts
                        JOIN teachers t ON t.id = ts.teacher_id
                        WHERE ts.school_id = %s AND ts.day_of_week = %s AND ts.period_no = %s
                          AND LOWER(ts.grade) = LOWER(%s) AND ts.teacher_id != %s
                          AND ts.slot_type IN ('CLASS', 'LAB')
                        LIMIT 1;
                        """,
                        (sid, day, p_no, grade, tr["id"]),
                    )
                    conflict = cur.fetchone()
                    if conflict:
                        raise ValueError(f"Class {grade} is already scheduled with {conflict['other_teacher']} on {day.title()} P{p_no}")

                cur.execute(
                    "SELECT id FROM teacher_schedules WHERE school_id = %s AND teacher_id = %s AND day_of_week = %s AND period_no = %s LIMIT 1;",
                    (sid, tr["id"], day, p_no),
                )
                ex = cur.fetchone()
                if ex:
                    if not payload.overwrite_existing:
                        skipped_cnt += 1
                        cur.execute("RELEASE SAVEPOINT sp_sch_import;")
                        continue
                    cur.execute(
                        """
                        UPDATE teacher_schedules SET
                            start_time = %s, end_time = %s, grade = %s, subject = %s,
                            room = %s, slot_type = %s, notes = %s,
                            updated_by_role = %s, updated_by_name = %s, updated_at = CURRENT_TIMESTAMP
                        WHERE id = %s;
                        """,
                        (start_time, end_time, grade, subject, room, slot_type, notes, clean_text(actor_role, 20), clean_text(actor_name, 160), ex["id"]),
                    )
                    updated_cnt += 1
                else:
                    cur.execute(
                        """
                        INSERT INTO teacher_schedules (
                            school_id, teacher_id, day_of_week, period_no, start_time, end_time,
                            grade, subject, room, slot_type, notes, updated_by_role, updated_by_name, updated_at
                        )
                        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,CURRENT_TIMESTAMP);
                        """,
                        (sid, tr["id"], day, p_no, start_time, end_time, grade, subject, room, slot_type, notes, clean_text(actor_role, 20), clean_text(actor_name, 160)),
                    )
                    inserted_cnt += 1

                touched_teachers.add(tr["id"])
                cur.execute("RELEASE SAVEPOINT sp_sch_import;")
            except HTTPException as hex_err:
                cur.execute("ROLLBACK TO SAVEPOINT sp_sch_import;")
                cur.execute("RELEASE SAVEPOINT sp_sch_import;")
                skipped_cnt += 1
                errors.append({"row": row_num, "identifier": f"{tr['emp_code']} {day_raw} P{period_raw}", "error": str(hex_err.detail)})
            except Exception as exc:
                cur.execute("ROLLBACK TO SAVEPOINT sp_sch_import;")
                cur.execute("RELEASE SAVEPOINT sp_sch_import;")
                skipped_cnt += 1
                errors.append({"row": row_num, "identifier": f"{tr['emp_code']} {day_raw} P{period_raw}", "error": str(exc)[:180]})

        total_saved = inserted_cnt + updated_cnt
        if total_saved > 0:
            record_activity_log(
                cur, sid, session, "ENTRY", "Weekly Schedule",
                f"Bulk CSV schedule import: {total_saved} period slot(s) saved ({inserted_cnt} new, {updated_cnt} updated) across {len(touched_teachers)} teacher(s)",
                target_name=f"{len(touched_teachers)} Teacher(s)",
                actor_view=x_actor_view,
            )
        conn.commit()
        return {
            "total_rows": len(rows),
            "teachers_updated": len(touched_teachers),
            "slots_saved": total_saved,
            "inserted": inserted_cnt,
            "updated": updated_cnt,
            "cleared": cleared_cnt,
            "skipped": skipped_cnt,
            "error_count": len(errors),
            "errors": errors[:100],
        }
    finally:
        cur.close()
        conn.close()


@app.patch("/api/v1/teacher-schedules/{slot_id}")
def update_teacher_schedule_slot(
    slot_id: int,
    payload: TeacherScheduleSlotUpdate,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    data = fields_set(payload)
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM teacher_schedules WHERE id = %s;", (slot_id,))
        existing = cur.fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Schedule slot not found.")
        enforce_school_scope(session, existing["school_id"])
        if session["role"] == "teacher":
            my_tid = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
            perms = get_school_permissions(cur, existing["school_id"])
            if perms.get("teacher", {}).get("sections", {}).get("schedule", "view") != "edit" or int(my_tid or -1) != int(existing["teacher_id"]):
                raise HTTPException(status_code=403, detail="Only School Management can edit teacher schedules.")

        day = _normalize_day_of_week(data["day_of_week"]) if "day_of_week" in data and data["day_of_week"] else existing["day_of_week"]
        p_no = int(data["period_no"]) if "period_no" in data and data["period_no"] is not None else existing["period_no"]
        if not (1 <= p_no <= 10):
            raise HTTPException(status_code=400, detail="Period number must be between 1 and 10.")
        slot_type = _normalize_slot_type(data["slot_type"]) if "slot_type" in data and data["slot_type"] else existing["slot_type"]
        start_time = clean_text(data["start_time"], 15) if "start_time" in data else existing["start_time"]
        end_time = clean_text(data["end_time"], 15) if "end_time" in data else existing["end_time"]
        grade = clean_text(data["grade"], 40) if "grade" in data else existing["grade"]
        subject = clean_text(data["subject"], 100) if "subject" in data else existing["subject"]
        room = clean_text(data["room"], 60) if "room" in data else existing["room"]
        notes = clean_text(data["notes"], 240) if "notes" in data else existing["notes"]

        actor_role_val = clean_text(session.get("role") or "management", 20)
        actor_name_val = clean_text(session.get("display_name") or actor_role_val.title(), 160)
        cur.execute(
            """
            UPDATE teacher_schedules
            SET day_of_week = %s, period_no = %s, start_time = %s, end_time = %s,
                grade = %s, subject = %s, room = %s, slot_type = %s, notes = %s,
                updated_by_role = %s, updated_by_name = %s,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = %s RETURNING *;
            """,
            (day, p_no, start_time, end_time, grade, subject, room, slot_type, notes, actor_role_val, actor_name_val, slot_id),
        )
        updated = dict(cur.fetchone())
        record_activity_log(
            cur, existing["school_id"], session, "UPDATE", "Weekly Schedule",
            f"Updated schedule slot #{slot_id} ({day.title()} P{p_no}: {subject})",
            grade=grade, target_name=subject, actor_view=x_actor_view,
        )
        conn.commit()
        return updated
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=409, detail="This teacher already has a period assigned at that day & period number.")
    finally:
        cur.close()
        conn.close()


@app.delete("/api/v1/teacher-schedules/{slot_id}")
def delete_teacher_schedule_slot(
    slot_id: int,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT * FROM teacher_schedules WHERE id = %s;", (slot_id,))
        existing = cur.fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Schedule slot not found.")
        enforce_school_scope(session, existing["school_id"])
        if session["role"] == "teacher":
            my_tid = session.get("subject_id") or (session.get("meta") or {}).get("teacher_id")
            perms = get_school_permissions(cur, existing["school_id"])
            if perms.get("teacher", {}).get("sections", {}).get("schedule", "view") != "edit" or int(my_tid or -1) != int(existing["teacher_id"]):
                raise HTTPException(status_code=403, detail="Only School Management can delete teacher schedule slots.")
        cur.execute("DELETE FROM teacher_schedules WHERE id = %s;", (slot_id,))
        record_activity_log(
            cur, existing["school_id"], session, "DELETE", "Weekly Schedule",
            f"Removed {existing['day_of_week'].title()} Period {existing['period_no']} ({existing['subject']})",
            grade=existing["grade"], target_name=existing["subject"], actor_view=x_actor_view,
        )
        conn.commit()
        return {"deleted": True, "id": slot_id}
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/teacher-schedules/seed-default")
def seed_default_schedule_endpoint(
    payload: SeedScheduleRequest,
    session: dict = Depends(require_roles("admin", "management")),
):
    """Auto-generate a balanced Mon-Sat starter weekly schedule for a teacher."""
    scoped_sid = enforce_school_scope(session, payload.school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, school_id, full_name, subject, assigned_classes, primary_class_section FROM teachers WHERE id = %s;", (payload.teacher_id,))
        tr = cur.fetchone()
        if not tr:
            raise HTTPException(status_code=404, detail="Teacher not found.")
        sid = scoped_sid if scoped_sid is not None else tr["school_id"]
        enforce_school_scope(session, tr["school_id"])
        cnt = _seed_schedule_for_teacher(cur, sid, dict(tr), overwrite=bool(payload.overwrite), actor_role=session.get("role", "management"), actor_name=session.get("display_name", ""))
        conn.commit()
        return {"seeded": True, "teacher_id": tr["id"], "inserted": cnt}
    finally:
        cur.close()
        conn.close()


# ---------- Activity Log Status (STRICTLY Admin & Management Only — Tracks Teacher & Student Actions) ----------

def _query_activity_logs(
    cur,
    session: dict,
    school_id: Optional[int] = None,
    actor_role: Optional[str] = None,
    action_type: Optional[str] = None,
    module: Optional[str] = None,
    search: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 300,
):
    scoped_sid = enforce_school_scope(session, school_id)
    clauses = ["l.actor_role IN ('teacher', 'student')"]
    params = []

    if session.get("role") != "admin":
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        clauses.append("l.school_id = %s")
        params.append(sid)
    elif school_id is not None:
        clauses.append("l.school_id = %s")
        params.append(school_id)

    if actor_role and actor_role.strip().lower() in ("teacher", "student"):
        clauses.append("l.actor_role = %s")
        params.append(actor_role.strip().lower())

    if action_type and action_type.strip().upper() in ("ADD", "UPDATE", "DELETE", "ENTRY"):
        clauses.append("l.action_type = %s")
        params.append(action_type.strip().upper())

    if module and module.strip() and module.strip().upper() != "ALL":
        clauses.append("LOWER(l.module) = LOWER(%s)")
        params.append(module.strip())

    if start_date and re.fullmatch(r"\d{4}-\d{2}-\d{2}", start_date.strip()):
        clauses.append("l.logged_date >= %s")
        params.append(start_date.strip())

    if end_date and re.fullmatch(r"\d{4}-\d{2}-\d{2}", end_date.strip()):
        clauses.append("l.logged_date <= %s")
        params.append(end_date.strip())

    if search and search.strip():
        like_pat = f"%{search.strip()}%"
        clauses.append("(l.actor_name ILIKE %s OR l.description ILIKE %s OR l.target_name ILIKE %s OR l.module ILIKE %s OR l.grade ILIKE %s)")
        params.extend([like_pat, like_pat, like_pat, like_pat, like_pat])

    safe_limit = max(1, min(1000, int(limit or 300)))
    where_sql = " AND ".join(clauses)

    cur.execute(
        f"""
        SELECT l.id, l.school_id, COALESCE(sc.short_name, sc.name, 'School') AS school_name,
               l.actor_role, l.actor_id, l.actor_name, l.action_type, l.module,
               l.grade, l.target_name, l.description, l.logged_date, l.logged_time,
               TO_CHAR(l.created_at, 'YYYY-MM-DD HH24:MI:SS') AS created_at
        FROM activity_logs l
        LEFT JOIN schools sc ON sc.id = l.school_id
        WHERE {where_sql}
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT %s;
        """,
        (*params, safe_limit),
    )
    rows = [dict(r) for r in cur.fetchall()]

    cur.execute(
        f"""
        SELECT
            COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN l.actor_role = 'teacher' THEN 1 ELSE 0 END), 0) AS teacher_count,
            COALESCE(SUM(CASE WHEN l.actor_role = 'student' THEN 1 ELSE 0 END), 0) AS student_count,
            COALESCE(SUM(CASE WHEN l.action_type = 'ADD' THEN 1 ELSE 0 END), 0) AS add_count,
            COALESCE(SUM(CASE WHEN l.action_type = 'UPDATE' THEN 1 ELSE 0 END), 0) AS update_count,
            COALESCE(SUM(CASE WHEN l.action_type = 'ENTRY' THEN 1 ELSE 0 END), 0) AS entry_count,
            COALESCE(SUM(CASE WHEN l.action_type = 'DELETE' THEN 1 ELSE 0 END), 0) AS delete_count
        FROM activity_logs l
        WHERE {where_sql};
        """,
        tuple(params),
    )
    agg = dict(cur.fetchone() or {})
    summary = {k: int(agg.get(k) or 0) for k in ("total", "teacher_count", "student_count", "add_count", "update_count", "entry_count", "delete_count")}

    # Distinct modules available in scope for filter dropdown
    mod_clause = "actor_role IN ('teacher', 'student')"
    mod_params = []
    if session.get("role") != "admin":
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        mod_clause += " AND school_id = %s"
        mod_params.append(sid)
    elif school_id is not None:
        mod_clause += " AND school_id = %s"
        mod_params.append(school_id)
    cur.execute(f"SELECT DISTINCT module FROM activity_logs WHERE {mod_clause} AND TRIM(module) != '' ORDER BY module ASC;", tuple(mod_params))
    modules = [r["module"] for r in cur.fetchall()]
    return rows, summary, modules


@app.get("/api/v1/activity-logs")
def list_activity_logs(
    school_id: Optional[int] = None,
    actor_role: Optional[str] = None,
    action_type: Optional[str] = None,
    module: Optional[str] = None,
    search: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 300,
    session: dict = Depends(require_roles("admin", "management")),
):
    """STRICTLY ADMIN & MANAGEMENT ONLY: View all Teacher & Student additions, updates, entries & deletions."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        rows, summary, modules = _query_activity_logs(
            cur, session, school_id=school_id, actor_role=actor_role, action_type=action_type,
            module=module, search=search, start_date=start_date, end_date=end_date, limit=limit,
        )
        return {
            "logs": rows,
            "summary": summary,
            "modules": modules,
        }
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/activity-logs/export.csv")
def export_activity_logs_csv(
    school_id: Optional[int] = None,
    actor_role: Optional[str] = None,
    action_type: Optional[str] = None,
    module: Optional[str] = None,
    search: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    session: dict = Depends(require_roles("admin", "management")),
):
    """STRICTLY ADMIN & MANAGEMENT ONLY: Export filtered Teacher & Student activity logs as CSV."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        rows, _, _ = _query_activity_logs(
            cur, session, school_id=school_id, actor_role=actor_role, action_type=action_type,
            module=module, search=search, start_date=start_date, end_date=end_date, limit=1000,
        )
    finally:
        cur.close()
        conn.close()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Log ID", "Date", "Time", "Role", "User Name", "Action", "Module", "Class", "Target", "Description", "School"])
    for r in rows:
        writer.writerow([
            r["id"], r["logged_date"], r["logged_time"], r["actor_role"].upper(),
            r["actor_name"], r["action_type"], r["module"], r["grade"],
            r["target_name"], r["description"], r["school_name"],
        ])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=shikshalite_log_status.csv"},
    )


# ---------- UDISE+ CSV Export ----------

@app.get("/api/v1/export/udise")
def export_udise_csv(
    school_id: Optional[int] = None,
    grade: Optional[str] = None,
    test_id: Optional[int] = None,
    token: Optional[str] = None,
    authorization: Optional[str] = Header(default=None),
):
    """STRICTLY ADMIN & MANAGEMENT ONLY: Download UDISE+ compliance CSV."""
    auth_hdr = authorization or (f"Bearer {token.strip()}" if token else None)
    session = _lookup_session_by_bearer(auth_hdr)
    if not session:
        raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
    if session["role"] not in ("admin", "management"):
        raise HTTPException(status_code=403, detail="Forbidden: UDISE+ export is restricted to Administrators and Management.")
    school_id = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = school_id if school_id is not None else default_school_id(cur)
        if grade and grade.strip():
            clean_grade = grade.strip()
            cur.execute(
                "SELECT * FROM students WHERE school_id = %s AND grade = %s ORDER BY roll_no ASC;",
                (sid, clean_grade),
            )
            safe_grade = re.sub(r"[^A-Za-z0-9_-]+", "_", clean_grade)
            filename = f"udise_export_{safe_grade}.csv"
        else:
            cur.execute(
                "SELECT * FROM students WHERE school_id = %s ORDER BY grade ASC, roll_no ASC;",
                (sid,),
            )
            filename = "udise_export.csv"
        students = cur.fetchall()

        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow([
            "Roll No", "Student Name", "Class", "Admission Date", "DOB (DDMMYYYY)",
            "Address Line 1", "Address Line 2", "City", "State", "Pincode",
            "Father Name", "Father Phone", "Mother Name", "Mother Phone",
            "Guardian Name", "Guardian Relation", "Guardian Phone",
            "Commute Mode", "Commute Details",
            "Attendance", "Test", "Overall %", "Grade", "Remarks"
        ])

        for stu in students:
            cur.execute(
                "SELECT * FROM tests WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
                (stu["school_id"], stu["grade"]),
            )
            t_rows = cur.fetchall()
            t_row = next((t for t in t_rows if t["id"] == test_id), None) if test_id is not None else (t_rows[0] if t_rows else None)
            cur.execute(
                "SELECT * FROM subjects WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
                (stu["school_id"], stu["grade"]),
            )
            s_rows = cur.fetchall()
            rep = build_student_report_dict(cur, stu, t_row, s_rows, view="management")
            pct_str = f"{rep['overall_percentage']}%" if rep.get("overall_percentage") is not None else "N/A"
            writer.writerow([
                stu["roll_no"],
                stu["full_name"],
                stu["grade"],
                stu.get("admission_date") or "",
                stu.get("dob") or "",
                stu.get("address_line1") or "",
                stu.get("address_line2") or "",
                stu.get("city") or "",
                stu.get("state") or "",
                stu.get("pincode") or "",
                stu.get("father_name") or "",
                stu.get("father_phone") or "",
                stu.get("mother_name") or "",
                stu.get("mother_phone") or "",
                stu.get("guardian_name") or "",
                stu.get("guardian_relation") or "",
                stu.get("guardian_phone") or "",
                stu.get("commute_mode") or "",
                stu.get("commute_details") or "",
                stu["status"],
                rep["test_name"] or "",
                pct_str,
                rep["overall_grade"],
                rep["remark"] or "",
            ])
    finally:
        cur.close()
        conn.close()

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )




# ---------- PU & Degree College Suite APIs (Main Admin Controlled via feature_access) ----------

def _get_school_college_grants(cur, school_id: int) -> dict:
    cur.execute("SELECT education_level, feature_access FROM schools WHERE id = %s;", (school_id,))
    row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="School not found")
    fa = normalize_feature_access(row.get("feature_access"))
    mods = fa.get("modules") or {}
    return {
        "education_level": str(row.get("education_level") or "K10_SCHOOL").upper(),
        "pu_college": bool(mods.get("pu_college", False)),
        "degree_college": bool(mods.get("degree_college", False)),
        "college_academics": bool(mods.get("college_academics", False)),
        "college_compliance": bool(mods.get("college_compliance", False)),
        "any_college": any(bool(mods.get(k, False)) for k in COLLEGE_FEATURE_KEYS),
    }


@app.get("/api/v1/college/catalog")
def get_college_stream_catalog(
    school_id: Optional[int] = None,
    session: dict = Depends(get_current_session),
):
    """Return full PU & Degree College stream, combination, semester, subject, and UGC 10-pt grading catalog."""
    scoped_sid = enforce_school_scope(session, school_id)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        grants = _get_school_college_grants(cur, sid) if sid is not None else {k: True for k in COLLEGE_FEATURE_KEYS}
        pu_out = {}
        for s_key, s_val in PU_STREAMS_CATALOG.items():
            combs = {}
            for c_key, c_val in s_val["combinations"].items():
                combs[c_key] = {
                    "title": c_val["title"],
                    "prep_tracks": c_val["prep_tracks"],
                    "subjects": get_catalog_subjects("PU", s_key, c_key),
                }
            pu_out[s_key] = {"label": s_val["label"], "combinations": combs}

        deg_out = {}
        for p_key, p_val in DEGREE_PROGRAMS_CATALOG.items():
            combs = {}
            for c_key in p_val["combinations"].keys():
                combs[c_key] = {
                    "sem1_2": get_catalog_subjects("DEGREE", p_key, c_key, 1),
                    "sem3_4": get_catalog_subjects("DEGREE", p_key, c_key, 3),
                    "sem5_plus": get_catalog_subjects("DEGREE", p_key, c_key, 5),
                }
            deg_out[p_key] = {
                "label": p_val["label"],
                "semesters": p_val["semesters"],
                "combinations": combs,
            }

        return {
            "grants": grants,
            "pu_years": [
                {"year_no": 1, "grade_num": 11, "label": "1st PUC"},
                {"year_no": 2, "grade_num": 12, "label": "2nd PUC"},
            ],
            "second_languages": ["Kannada", "Hindi", "Sanskrit", "French", "Urdu", "Tamil", "Telugu"],
            "pu_streams": pu_out,
            "degree_programs": deg_out,
            "ugc_scale": [
                {"grade": "O", "point": 10, "min_pct": 90, "desc": "Outstanding"},
                {"grade": "A+", "point": 9, "min_pct": 80, "desc": "Excellent"},
                {"grade": "A", "point": 8, "min_pct": 70, "desc": "Very Good"},
                {"grade": "B+", "point": 7, "min_pct": 60, "desc": "Good"},
                {"grade": "B", "point": 6, "min_pct": 55, "desc": "Above Average"},
                {"grade": "C", "point": 5, "min_pct": 50, "desc": "Average"},
                {"grade": "P", "point": 4, "min_pct": 40, "desc": "Pass"},
                {"grade": "F", "point": 0, "min_pct": 0, "desc": "Fail / Reappear"},
            ],
        }
    finally:
        cur.close()
        conn.close()


def _seed_college_subjects_and_exams(
    cur,
    school_id: int,
    grade_label: str,
    program_level: str,
    stream: str,
    combination: str,
    semester_no: int = 0,
    second_language: str = "Kannada",
    replace_existing: bool = False,
) -> int:
    subs = get_catalog_subjects(program_level, stream, combination, semester_no, second_language)
    if replace_existing:
        cur.execute("DELETE FROM subjects WHERE school_id = %s AND grade = %s;", (school_id, grade_label))
    inserted = 0
    for s in subs:
        cur.execute(
            """
            INSERT INTO subjects (school_id, grade, name, default_total_marks, subject_code, subject_type, credits, internal_max, external_max, stream)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (school_id, grade, name)
            DO UPDATE SET
                subject_code = EXCLUDED.subject_code,
                subject_type = EXCLUDED.subject_type,
                credits = EXCLUDED.credits,
                internal_max = EXCLUDED.internal_max,
                external_max = EXCLUDED.external_max,
                stream = EXCLUDED.stream;
            """,
            (
                school_id, grade_label, s["name"], s["default_total_marks"],
                s["subject_code"], s["subject_type"], s["credits"],
                s["internal_max"], s["external_max"], stream,
            ),
        )
        inserted += 1

    cur.execute("SELECT COUNT(*) AS cnt FROM tests WHERE school_id = %s AND grade = %s;", (school_id, grade_label))
    if (cur.fetchone()["cnt"] or 0) == 0:
        exam_list = (
            [("First Test", ""), ("Mid-Term Exam", ""), ("Preparatory Exam", ""), ("Annual Board Exam", "")]
            if program_level == "PU"
            else [("Internal Assessment 1 (IA-1)", ""), ("Internal Assessment 2 (IA-2)", ""), ("Lab Practical Exam", ""), ("End-Semester Exam (SEE)", "")]
        )
        for ename, edate in exam_list:
            cur.execute(
                "INSERT INTO tests (school_id, grade, name, test_date) VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING;",
                (school_id, grade_label, ename, edate),
            )
    return inserted


@app.post("/api/v1/college/cohorts")
def create_college_cohort(
    payload: CollegeCohortCreate,
    session: dict = Depends(require_roles("admin", "management")),
):
    """Create a PU Stream batch (1st/2nd PUC) or Degree Program Semester (Sem 1-8) with stream subjects."""
    scoped_sid = enforce_school_scope(session, payload.school_id)
    lvl = clean_text(payload.program_level or "PU", 20).upper()
    if lvl not in ("PU", "DEGREE"):
        raise HTTPException(status_code=400, detail="program_level must be PU or DEGREE")

    stream = clean_text(payload.stream, 60)
    combination = clean_text(payload.combination, 80)
    section = clean_text(payload.section or "A", 12).upper() or "A"

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        grants = _get_school_college_grants(cur, sid)
        if session["role"] != "admin":
            if lvl == "PU" and not grants["pu_college"]:
                raise HTTPException(status_code=403, detail="PU College module is not enabled by Main Admin for this institution.")
            if lvl == "DEGREE" and not grants["degree_college"]:
                raise HTTPException(status_code=403, detail="Degree College module is not enabled by Main Admin for this institution.")

        if lvl == "PU":
            yr = 2 if int(payload.year_or_sem or 1) == 2 else 1
            grade_num = 10 + yr  # 11 or 12
            short_comb = combination.split(" ")[0][:16] or stream[:12]
            sec_key = f"{short_comb}-{section}"[:30]
            label = f"{'1st' if yr == 1 else '2nd'} PUC {short_comb}-{section}"[:60]
            sem_no = 0
        else:
            sem_no = max(1, min(8, int(payload.year_or_sem or 1)))
            grade_num = 12 + sem_no  # 13..20
            short_prog = stream.replace(" / ", "/").replace(" ", "")[:14]
            short_comb = combination.split("(")[0].strip()[:10]
            sec_key = f"{short_prog}-{section}"[:30]
            label = f"{short_prog} Sem-{sem_no} ({section})"[:60]
            if short_comb and short_comb.lower() not in ("general", "general commerce", "general management", "core computer applications"):
                sec_key = f"{short_prog}-{short_comb[:8]}-{section}"[:30]
                label = f"{short_prog} {short_comb[:10]} S{sem_no}-{section}"[:60]

        cur.execute(
            """
            INSERT INTO classes (school_id, grade_num, section, label, program_level, stream, combination, semester_no)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *;
            """,
            (sid, grade_num, sec_key, label, lvl, stream, combination, sem_no),
        )
        created = dict(cur.fetchone())
        seeded_cnt = 0
        if payload.seed_subjects:
            seeded_cnt = _seed_college_subjects_and_exams(
                cur, sid, label, lvl, stream, combination, sem_no, payload.second_language or "Kannada", replace_existing=False
            )
        ensure_and_sync_whatsapp_group(cur, sid, label)
        conn.commit()
        created["seeded_subjects_count"] = seeded_cnt
        return created
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(status_code=400, detail="This PU/Degree stream batch already exists in this institution.")
    finally:
        cur.close()
        conn.close()


@app.post("/api/v1/college/seed-stream-subjects")
def seed_stream_subjects_to_class(
    payload: CollegeSeedSubjectsPayload,
    session: dict = Depends(require_roles("admin", "management")),
):
    """Apply curated PU or Degree stream subjects onto an existing class/cohort."""
    scoped_sid = enforce_school_scope(session, payload.school_id)
    lvl = clean_text(payload.program_level or "PU", 20).upper()
    grade_lbl = clean_text(payload.grade, 60)
    if not grade_lbl:
        raise HTTPException(status_code=400, detail="Target class/cohort grade is required.")
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        grants = _get_school_college_grants(cur, sid)
        if session["role"] != "admin":
            if lvl == "PU" and not grants["pu_college"]:
                raise HTTPException(status_code=403, detail="PU College module is not enabled by Main Admin.")
            if lvl == "DEGREE" and not grants["degree_college"]:
                raise HTTPException(status_code=403, detail="Degree College module is not enabled by Main Admin.")

        cnt = _seed_college_subjects_and_exams(
            cur,
            sid,
            grade_lbl,
            lvl,
            clean_text(payload.stream, 60),
            clean_text(payload.combination, 80),
            int(payload.semester_no or 0),
            payload.second_language or "Kannada",
            replace_existing=bool(payload.replace_existing),
        )
        cur.execute(
            """
            UPDATE classes
            SET program_level = %s, stream = %s, combination = %s, semester_no = %s
            WHERE school_id = %s AND label = %s;
            """,
            (lvl, clean_text(payload.stream, 60), clean_text(payload.combination, 80), int(payload.semester_no or 0), sid, grade_lbl),
        )
        conn.commit()
        return {"seeded": True, "grade": grade_lbl, "subjects_applied": cnt}
    finally:
        cur.close()
        conn.close()


@app.get("/api/v1/college/overview")
def get_college_suite_overview(
    school_id: Optional[int] = None,
    grade: str = "5-A",
    test_id: Optional[int] = None,
    view: str = "management",
    session: dict = Depends(get_current_session),
):
    """Unified PU & Degree College dashboard: cohorts, stream subjects, IA+SEE/SGPA, 75% eligibility, hall tickets, electives & outcomes."""
    scoped_sid = enforce_school_scope(session, school_id)
    eff_view = resolve_effective_view(view, session)
    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        if sid is None:
            raise HTTPException(status_code=404, detail="School not found")
        grants = _get_school_college_grants(cur, sid)
        if not grants["any_college"] and session["role"] != "admin":
            raise HTTPException(status_code=403, detail="PU & Degree College features are not enabled for this institution.")

        stu_scope_id, live_grade = get_student_scope(cur, session)
        clean_grade = live_grade if live_grade else grade.strip()

        cur.execute(
            "SELECT * FROM classes WHERE school_id = %s ORDER BY grade_num ASC, section ASC;",
            (sid,),
        )
        all_classes = [dict(r) for r in cur.fetchall()]
        active_cohort = next((c for c in all_classes if c["label"] == clean_grade), None)
        college_cohorts = [c for c in all_classes if str(c.get("program_level") or "SCHOOL").upper() in ("PU", "DEGREE") or int(c.get("grade_num") or 0) >= 11]

        cur.execute(
            "SELECT * FROM subjects WHERE school_id = %s AND grade = %s ORDER BY id ASC;",
            (sid, clean_grade),
        )
        subjects = []
        for s in cur.fetchall():
            sd = dict(s)
            sd["default_total_marks"] = float(sd["default_total_marks"])
            sd["credits"] = float(sd.get("credits") or 0)
            sd["internal_max"] = float(sd.get("internal_max") or 0)
            sd["external_max"] = float(sd.get("external_max") or sd["default_total_marks"])
            subjects.append(sd)

        cur.execute("SELECT * FROM tests WHERE school_id = %s AND grade = %s ORDER BY id ASC;", (sid, clean_grade))
        tests = [dict(t) for t in cur.fetchall()]
        selected_test = next((t for t in tests if t["id"] == test_id), None) if test_id is not None else (tests[0] if tests else None)

        if stu_scope_id is not None:
            cur.execute("SELECT * FROM students WHERE id = %s AND COALESCE(erased, FALSE) = FALSE;", (stu_scope_id,))
        else:
            cur.execute(
                "SELECT * FROM students WHERE school_id = %s AND grade = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY roll_no ASC;",
                (sid, clean_grade),
            )
        students = cur.fetchall()

        cur.execute(
            "SELECT * FROM college_academic_records WHERE school_id = %s AND grade = %s;",
            (sid, clean_grade),
        )
        rec_by_stu = {r["student_id"]: dict(r) for r in cur.fetchall()}

        role_perms = get_school_permissions(cur, sid)
        allow_raw = True if eff_view == "management" else bool(role_perms[eff_view]["features"].get("show_raw_marks", eff_view == "teacher"))

        student_rows = []
        eligible_cnt = 0
        condonation_cnt = 0
        shortage_cnt = 0
        sgpa_vals = []

        for stu in students:
            cur.execute(
                """
                SELECT
                    COUNT(*) AS total_days,
                    COALESCE(SUM(CASE WHEN UPPER(status) = 'PRESENT' THEN 1 ELSE 0 END), 0) AS present_days,
                    COALESCE(SUM(CASE WHEN UPPER(status) = 'HALF-DAY' THEN 1 ELSE 0 END), 0) AS half_days
                FROM attendance_history
                WHERE student_id = %s;
                """,
                (stu["id"],),
            )
            att_agg = cur.fetchone() or {}
            tot_d = int(att_agg.get("total_days") or 0)
            pres_d = int(att_agg.get("present_days") or 0)
            half_d = int(att_agg.get("half_days") or 0)
            if tot_d > 0:
                att_pct = round(((pres_d + 0.5 * half_d) / tot_d) * 100, 1)
            else:
                st_now = str(stu.get("status") or "PRESENT").upper()
                att_pct = 100.0 if st_now == "PRESENT" else (50.0 if st_now == "HALF-DAY" else 0.0)

            if att_pct >= 75.0:
                att_elig = "ELIGIBLE"
                eligible_cnt += 1
            elif att_pct >= 65.0:
                att_elig = "CONDONATION"
                condonation_cnt += 1
            else:
                att_elig = "SHORTAGE"
                shortage_cnt += 1

            rep = build_student_report_dict(cur, stu, selected_test, subjects, view=eff_view, show_raw_marks=allow_raw)
            if rep.get("sgpa") is not None:
                sgpa_vals.append(float(rep["sgpa"]))

            crec = rec_by_stu.get(stu["id"]) or {}
            ht_override = str(crec.get("hall_ticket_status") or "AUTO").upper()
            effective_ht = (
                ("READY" if att_elig == "ELIGIBLE" else ("CONDONATION_REQ" if att_elig == "CONDONATION" else "HOLD_SHORTAGE"))
                if ht_override == "AUTO"
                else ht_override
            )

            student_rows.append({
                "student_id": stu["id"],
                "roll_no": stu["roll_no"],
                "full_name": stu["full_name"],
                "grade": stu["grade"],
                "attendance_days": tot_d,
                "attendance_pct": att_pct,
                "attendance_eligibility": att_elig,
                "hall_ticket_status": ht_override,
                "effective_hall_ticket": effective_ht,
                "report": rep,
                "record": {
                    "program_level": crec.get("program_level") or (active_cohort.get("program_level") if active_cohort else "PU"),
                    "stream": crec.get("stream") or (active_cohort.get("stream") if active_cohort else ""),
                    "combination": crec.get("combination") or (active_cohort.get("combination") if active_cohort else ""),
                    "semester_no": crec.get("semester_no") or (active_cohort.get("semester_no") if active_cohort else 0),
                    "second_language": crec.get("second_language") or "",
                    "open_elective": crec.get("open_elective") or "",
                    "skill_course": crec.get("skill_course") or "",
                    "mentor_name": crec.get("mentor_name") or "",
                    "project_title": crec.get("project_title") or "",
                    "internship_org": crec.get("internship_org") or "",
                    "exam_prep_track": crec.get("exam_prep_track") or "",
                    "placement_status": crec.get("placement_status") or "NOT_APPLICABLE",
                    "hall_ticket_status": ht_override,
                    "remarks": crec.get("remarks") or "",
                },
            })

        return {
            "grants": grants,
            "grade": clean_grade,
            "active_cohort": active_cohort,
            "college_cohorts": college_cohorts,
            "tests": tests,
            "active_test": selected_test,
            "subjects": subjects,
            "students": student_rows,
            "summary": {
                "total_students": len(student_rows),
                "college_cohort_count": len(college_cohorts),
                "eligible_count": eligible_cnt,
                "condonation_count": condonation_cnt,
                "shortage_count": shortage_cnt,
                "avg_sgpa": round(sum(sgpa_vals) / len(sgpa_vals), 2) if sgpa_vals else None,
                "total_credits": round(sum(float(s.get("credits") or 0) for s in subjects), 1),
            },
        }
    finally:
        cur.close()
        conn.close()


@app.put("/api/v1/college/students/{student_id}/record")
def upsert_college_student_record(
    student_id: int,
    payload: CollegeStudentRecordUpsert,
    session: dict = Depends(require_roles("admin", "management", "teacher")),
    x_actor_view: Optional[str] = Header(default=None, alias="X-Actor-View"),
):
    """Save PU/Degree electives, 2nd language, mentor, project/internship, CET/NEET/JEE track, placement & hall ticket override."""
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id, school_id, full_name, roll_no, grade FROM students WHERE id = %s;", (student_id,))
        stu = cur.fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found")
        sid = stu["school_id"]
        enforce_school_scope(session, sid)
        grants = _get_school_college_grants(cur, sid)
        if not grants["any_college"] and session["role"] != "admin":
            raise HTTPException(status_code=403, detail="PU & Degree College module is disabled by Main Admin.")

        grade_val = clean_text(payload.grade or stu["grade"], 60)
        prog_lvl = clean_text(payload.program_level or "PU", 20).upper()
        if prog_lvl not in ("PU", "DEGREE", "SCHOOL"):
            prog_lvl = "PU"
        ht_val = clean_text(payload.hall_ticket_status or "AUTO", 30).upper()
        if ht_val not in ("AUTO", "ISSUED", "HOLD", "CONDONED"):
            ht_val = "AUTO"
        pl_val = clean_text(payload.placement_status or "NOT_APPLICABLE", 40).upper()
        if pl_val not in ("NOT_APPLICABLE", "PREPARING", "SHORTLISTED", "PLACED", "HIGHER_STUDIES", "ENTREPRENEURSHIP"):
            pl_val = "NOT_APPLICABLE"

        cur.execute(
            """
            INSERT INTO college_academic_records (
                school_id, student_id, grade, program_level, stream, combination, semester_no,
                second_language, open_elective, skill_course, mentor_name, project_title,
                internship_org, exam_prep_track, placement_status, hall_ticket_status, remarks, updated_at
            )
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,CURRENT_TIMESTAMP)
            ON CONFLICT (student_id, grade)
            DO UPDATE SET
                program_level = EXCLUDED.program_level,
                stream = EXCLUDED.stream,
                combination = EXCLUDED.combination,
                semester_no = EXCLUDED.semester_no,
                second_language = EXCLUDED.second_language,
                open_elective = EXCLUDED.open_elective,
                skill_course = EXCLUDED.skill_course,
                mentor_name = EXCLUDED.mentor_name,
                project_title = EXCLUDED.project_title,
                internship_org = EXCLUDED.internship_org,
                exam_prep_track = EXCLUDED.exam_prep_track,
                placement_status = EXCLUDED.placement_status,
                hall_ticket_status = EXCLUDED.hall_ticket_status,
                remarks = EXCLUDED.remarks,
                updated_at = CURRENT_TIMESTAMP
            RETURNING *;
            """,
            (
                sid, student_id, grade_val, prog_lvl,
                clean_text(payload.stream, 60), clean_text(payload.combination, 80), int(payload.semester_no or 0),
                clean_text(payload.second_language, 60), clean_text(payload.open_elective, 120),
                clean_text(payload.skill_course, 120), clean_text(payload.mentor_name, 120),
                clean_text(payload.project_title, 200), clean_text(payload.internship_org, 160),
                clean_text(payload.exam_prep_track, 80), pl_val, ht_val,
                (payload.remarks or "").strip()[:1000],
            ),
        )
        saved = dict(cur.fetchone())
        record_activity_log(
            cur, sid, session, "UPDATE", "PU & Degree College",
            f"Updated college record (electives/mentor/hall ticket) for {stu['full_name']} (Roll #{stu['roll_no']}, {grade_val})",
            grade=grade_val, target_name=stu["full_name"], actor_view=x_actor_view,
        )
        conn.commit()
        return saved
    finally:
        cur.close()
        conn.close()




# ---------- Monday-Morning Principal Digest (Auto-Compiled 1-Page Weekly Executive Summary) ----------

@app.get("/api/v1/principal-digest")
def get_principal_weekly_digest(
    school_id: Optional[int] = None,
    week_end: Optional[str] = None,
    session: dict = Depends(require_roles("admin", "management")),
):
    """
    Auto-compile a 1-page printable weekly summary for the Principal / Management:
      1. 7-day campus attendance trends (student + faculty avg & week-over-week delta)
      2. Total fees collected (this week + overall collected vs balance due)
      3. Pending leave approvals (grouped by role + top pending requests)
      4. Students dropping below 75% attendance (Shortage <65% & Condonation 65-74.9%)
      5. Unsubmitted IA / Exam marks across all active classes, exams & subjects
    """
    scoped_sid = enforce_school_scope(session, school_id)
    now_ist = _now_ist()
    end_dt = now_ist.date()
    if week_end and re.fullmatch(r"\d{4}-\d{2}-\d{2}", week_end.strip()):
        try:
            end_dt = datetime.strptime(week_end.strip(), "%Y-%m-%d").date()
        except ValueError:
            pass
    start_dt = end_dt - timedelta(days=6)
    prev_end = start_dt - timedelta(days=1)
    prev_start = prev_end - timedelta(days=6)

    conn = get_conn()
    cur = conn.cursor()
    try:
        sid = scoped_sid if scoped_sid is not None else default_school_id(cur)
        if sid is None:
            raise HTTPException(status_code=404, detail="Institution not found.")

        cur.execute("SELECT * FROM schools WHERE id = %s;", (sid,))
        sc_row = cur.fetchone()
        if not sc_row:
            raise HTTPException(status_code=404, detail="Institution not found.")
        sc = serialize_school_row(sc_row)

        cur.execute("SELECT * FROM classes WHERE school_id = %s ORDER BY grade_num ASC, section ASC;", (sid,))
        classes = [dict(c) for c in cur.fetchall()]

        cur.execute(
            "SELECT * FROM students WHERE school_id = %s AND COALESCE(erased, FALSE) = FALSE ORDER BY grade ASC, roll_no ASC;",
            (sid,),
        )
        students = [sanitize_student_row(r) for r in cur.fetchall()]
        total_students = len(students)

        cur.execute("SELECT COUNT(*) AS cnt FROM teachers WHERE school_id = %s;", (sid,))
        total_faculty = int((cur.fetchone() or {}).get("cnt") or 0)

        # 1. Campus Attendance Trends (7-day daily breakdown + prior week avg)
        cur.execute(
            """
            SELECT att_date,
                   COUNT(*) AS marked,
                   COALESCE(SUM(CASE WHEN UPPER(status) = 'PRESENT' THEN 1 ELSE 0 END), 0) AS present_cnt,
                   COALESCE(SUM(CASE WHEN UPPER(status) = 'HALF-DAY' THEN 1 ELSE 0 END), 0) AS half_cnt,
                   COALESCE(SUM(CASE WHEN UPPER(status) = 'ABSENT' THEN 1 ELSE 0 END), 0) AS absent_cnt
            FROM attendance_history
            WHERE school_id = %s AND att_date BETWEEN %s AND %s
            GROUP BY att_date
            ORDER BY att_date ASC;
            """,
            (sid, prev_start.isoformat(), end_dt.isoformat()),
        )
        att_by_date = {r["att_date"]: dict(r) for r in cur.fetchall()}

        daily_trend = []
        week_pcts = []
        for offset in range(7):
            d = start_dt + timedelta(days=offset)
            d_iso = d.isoformat()
            rec = att_by_date.get(d_iso)
            if rec and int(rec["marked"] or 0) > 0:
                p_c = int(rec["present_cnt"] or 0)
                h_c = int(rec["half_cnt"] or 0)
                a_c = int(rec["absent_cnt"] or 0)
                m_c = int(rec["marked"] or 0)
                pct = round(((p_c + 0.5 * h_c) / m_c) * 100, 1)
                week_pcts.append(pct)
            else:
                p_c = h_c = a_c = m_c = 0
                pct = None
            daily_trend.append({
                "date": d_iso,
                "day_label": d.strftime("%a %d"),
                "present": p_c,
                "half_day": h_c,
                "absent": a_c,
                "marked": m_c,
                "pct": pct,
            })

        prev_pcts = []
        for offset in range(7):
            d_iso = (prev_start + timedelta(days=offset)).isoformat()
            rec = att_by_date.get(d_iso)
            if rec and int(rec["marked"] or 0) > 0:
                prev_pcts.append(((int(rec["present_cnt"] or 0) + 0.5 * int(rec["half_cnt"] or 0)) / int(rec["marked"])) * 100)

        week_avg_pct = round(sum(week_pcts) / len(week_pcts), 1) if week_pcts else None
        prev_week_avg_pct = round(sum(prev_pcts) / len(prev_pcts), 1) if prev_pcts else None
        delta_pct = round(week_avg_pct - prev_week_avg_pct, 1) if (week_avg_pct is not None and prev_week_avg_pct is not None) else None

        # Faculty attendance average this week
        cur.execute(
            """
            SELECT COUNT(*) AS marked,
                   COALESCE(SUM(CASE WHEN UPPER(status) = 'PRESENT' THEN 1 ELSE 0 END), 0) AS p_cnt,
                   COALESCE(SUM(CASE WHEN UPPER(status) = 'HALF-DAY' THEN 1 ELSE 0 END), 0) AS h_cnt
            FROM teacher_attendance_history
            WHERE school_id = %s AND att_date BETWEEN %s AND %s;
            """,
            (sid, start_dt.isoformat(), end_dt.isoformat()),
        )
        t_att = cur.fetchone() or {}
        t_marked = int(t_att.get("marked") or 0)
        faculty_avg_pct = round(((int(t_att.get("p_cnt") or 0) + 0.5 * int(t_att.get("h_cnt") or 0)) / t_marked) * 100, 1) if t_marked > 0 else None

        # 2. Fees Collected (This Week + Overall Snapshot)
        total_billed = 0.0
        total_collected = 0.0
        total_balance_due = 0.0
        collected_this_week = 0.0
        payments_this_week_count = 0
        paid_cnt = partial_cnt = pending_cnt = waiver_cnt = 0

        s_iso_lo, s_iso_hi = start_dt.isoformat(), end_dt.isoformat()
        for stu in students:
            nf = normalize_fee_record(stu.get("fee"))
            if not nf:
                continue
            st_f = str(nf.get("status") or "PENDING").upper()
            if st_f == "RTE_WAIVER":
                waiver_cnt += 1
                continue
            total_billed += float(nf.get("totalFee") or 0)
            total_collected += float(nf.get("paidAmount") or 0)
            total_balance_due += float(nf.get("balanceDue") or 0)
            if st_f == "PAID":
                paid_cnt += 1
            elif st_f == "PARTIAL":
                partial_cnt += 1
            else:
                pending_cnt += 1

            for pay in (nf.get("payments") or []):
                if not isinstance(pay, dict):
                    continue
                p_date_raw = str(pay.get("date") or pay.get("paidOn") or pay.get("recordedAt") or "").strip()[:10]
                if s_iso_lo <= p_date_raw <= s_iso_hi:
                    collected_this_week += float(pay.get("amount") or 0)
                    payments_this_week_count += 1

        collection_rate_pct = round((total_collected / total_billed) * 100, 1) if total_billed > 0 else 100.0

        # 3. Pending Leave Approvals
        cur.execute(
            """
            SELECT id, applicant_role, applicant_name, applicant_designation, grade,
                   leave_type, start_date, end_date, total_days, approval_stage, status
            FROM leave_requests
            WHERE school_id = %s AND UPPER(status) IN ('PENDING', 'RECOMMENDED')
            ORDER BY created_at DESC;
            """,
            (sid,),
        )
        pending_leaves_rows = [dict(r) for r in cur.fetchall()]
        by_role = {"student": 0, "teacher": 0, "management": 0}
        for lr in pending_leaves_rows:
            lr["total_days"] = float(lr.get("total_days") or 1)
            rk = str(lr.get("applicant_role") or "").lower()
            if rk in by_role:
                by_role[rk] += 1

        # 4. Students Dropping Below 75% Attendance (Campus-Wide)
        cur.execute(
            """
            SELECT student_id,
                   COUNT(*) AS total_days,
                   COALESCE(SUM(CASE WHEN UPPER(status) = 'PRESENT' THEN 1 ELSE 0 END), 0) AS present_days,
                   COALESCE(SUM(CASE WHEN UPPER(status) = 'HALF-DAY' THEN 1 ELSE 0 END), 0) AS half_days
            FROM attendance_history
            WHERE school_id = %s
            GROUP BY student_id;
            """,
            (sid,),
        )
        stu_att_map = {int(r["student_id"]): dict(r) for r in cur.fetchall()}

        below_75 = []
        shortage_cnt = 0
        condonation_cnt = 0
        for stu in students:
            agg = stu_att_map.get(int(stu["id"]))
            if not agg or int(agg["total_days"] or 0) == 0:
                continue
            tot_d = int(agg["total_days"])
            pct = round(((int(agg["present_days"] or 0) + 0.5 * int(agg["half_days"] or 0)) / tot_d) * 100, 1)
            if pct < 75.0:
                band = "SHORTAGE" if pct < 65.0 else "CONDONATION"
                if band == "SHORTAGE":
                    shortage_cnt += 1
                else:
                    condonation_cnt += 1
                below_75.append({
                    "student_id": stu["id"],
                    "roll_no": stu["roll_no"],
                    "full_name": stu["full_name"],
                    "grade": stu["grade"],
                    "attendance_pct": pct,
                    "days_logged": tot_d,
                    "band": band,
                })
        below_75.sort(key=lambda x: (x["attendance_pct"], x["grade"], x["roll_no"]))

        # 5. Unsubmitted IA / Exam Marks across all active classes with enrolled students
        stu_count_by_grade: dict[str, int] = {}
        for stu in students:
            g = stu["grade"]
            stu_count_by_grade[g] = stu_count_by_grade.get(g, 0) + 1

        unsubmitted_items = []
        total_missing_entries = 0
        if stu_count_by_grade:
            cur.execute("SELECT id, grade, name, test_date FROM tests WHERE school_id = %s ORDER BY id DESC;", (sid,))
            all_tests = [dict(t) for t in cur.fetchall()]
            cur.execute("SELECT id, grade, name, COALESCE(subject_code, '') AS subject_code FROM subjects WHERE school_id = %s ORDER BY id ASC;", (sid,))
            subs_by_grade: dict[str, list] = {}
            for s in cur.fetchall():
                subs_by_grade.setdefault(s["grade"], []).append(dict(s))

            cur.execute(
                """
                SELECT sm.test_id, sm.subject_id, COUNT(DISTINCT sm.student_id) AS entered_cnt
                FROM student_marks sm
                JOIN students st ON st.id = sm.student_id
                WHERE st.school_id = %s AND COALESCE(st.erased, FALSE) = FALSE
                GROUP BY sm.test_id, sm.subject_id;
                """,
                (sid,),
            )
            entered_map = {(int(r["test_id"]), int(r["subject_id"])): int(r["entered_cnt"] or 0) for r in cur.fetchall()}

            # Evaluate latest 2 exams per active grade so digest stays actionable and crisp
            tests_per_grade: dict[str, list] = {}
            for t in all_tests:
                if t["grade"] in stu_count_by_grade:
                    lst = tests_per_grade.setdefault(t["grade"], [])
                    if len(lst) < 2:
                        lst.append(t)

            for g, g_tests in tests_per_grade.items():
                g_total_stu = stu_count_by_grade.get(g, 0)
                g_subs = subs_by_grade.get(g, [])
                if g_total_stu <= 0 or not g_subs:
                    continue
                for t in g_tests:
                    for sub in g_subs:
                        ent = entered_map.get((int(t["id"]), int(sub["id"])), 0)
                        if ent < g_total_stu:
                            miss = g_total_stu - ent
                            total_missing_entries += miss
                            unsubmitted_items.append({
                                "grade": g,
                                "test_id": t["id"],
                                "test_name": t["name"],
                                "subject_id": sub["id"],
                                "subject_code": sub["subject_code"],
                                "subject_name": sub["name"],
                                "entered_count": ent,
                                "total_students": g_total_stu,
                                "missing_count": miss,
                                "completion_pct": round((ent / g_total_stu) * 100, 1),
                            })
            unsubmitted_items.sort(key=lambda x: (-x["missing_count"], x["grade"], x["subject_name"]))

        return {
            "institution": {
                "id": sc["id"],
                "name": sc["name"],
                "short_name": sc["short_name"],
                "branch": sc["branch"],
                "udise": sc["udise"],
                "education_level": sc["education_level"],
                "faculty_plural": sc.get("faculty_plural") or "Teachers",
                "total_students": total_students,
                "total_faculty": total_faculty,
                "total_classes": len(classes),
                "week_start": start_dt.isoformat(),
                "week_end": end_dt.isoformat(),
                "generated_at": now_ist.strftime("%Y-%m-%d %I:%M %p IST"),
            },
            "attendance_trends": {
                "daily": daily_trend,
                "week_avg_pct": week_avg_pct,
                "prev_week_avg_pct": prev_week_avg_pct,
                "delta_pct": delta_pct,
                "faculty_avg_pct": faculty_avg_pct,
            },
            "fees_summary": {
                "collected_this_week": round(collected_this_week, 2),
                "payments_this_week_count": payments_this_week_count,
                "total_collected": round(total_collected, 2),
                "total_billed": round(total_billed, 2),
                "total_balance_due": round(total_balance_due, 2),
                "collection_rate_pct": collection_rate_pct,
                "paid_count": paid_cnt,
                "partial_count": partial_cnt,
                "pending_count": pending_cnt,
                "waiver_count": waiver_cnt,
            },
            "pending_leaves": {
                "total_pending": len(pending_leaves_rows),
                "by_role": by_role,
                "items": pending_leaves_rows[:10],
            },
            "below_75_students": {
                "count": len(below_75),
                "shortage_count": shortage_cnt,
                "condonation_count": condonation_cnt,
                "students": below_75[:25],
            },
            "unsubmitted_ia_marks": {
                "gap_count": len(unsubmitted_items),
                "total_missing_entries": total_missing_entries,
                "items": unsubmitted_items[:25],
            },
        }
    finally:
        cur.close()
        conn.close()


# ---------- Step 3: Dynamic Organization Slug Routes (/{org_slug}/dashboard & /{org_slug}/app) ----------

@app.get("/{org_slug}/dashboard")
@app.get("/{org_slug}/dashboard/")
def serve_org_dashboard(org_slug: str):
    """Serve the school's dynamic slug-based dashboard URL (/{org_slug}/dashboard)."""
    clean_slug = re.sub(r"[^a-z0-9-]+", "", (org_slug or "").strip().lower())
    if not clean_slug or clean_slug in RESERVED_SLUGS:
        raise HTTPException(status_code=404, detail="Organization dashboard not found.")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id FROM schools WHERE LOWER(slug) = LOWER(%s) LIMIT 1;", (clean_slug,))
        if not cur.fetchone():
            raise HTTPException(status_code=404, detail=f"Organization '{clean_slug}' not found.")
    finally:
        cur.close()
        conn.close()
    bs_path = _resolve_bootstrap_dashboard_path()
    if bs_path:
        return _html_file_response(bs_path)
    proto_path = _resolve_prototype_path()
    if proto_path:
        return _html_file_response(proto_path)
    raise HTTPException(status_code=404, detail="Dashboard HTML not found.")


@app.get("/{org_slug}/app")
@app.get("/{org_slug}/app/")
def serve_org_react_app(org_slug: str):
    """Serve the zero-build Bootstrap 5.3 School Dashboard at /{org_slug}/app (falls back to React dist if present)."""
    clean_slug = re.sub(r"[^a-z0-9-]+", "", (org_slug or "").strip().lower())
    if not clean_slug or clean_slug in RESERVED_SLUGS:
        raise HTTPException(status_code=404, detail="Organization app not found.")
    bs_path = _resolve_bootstrap_dashboard_path()
    if bs_path:
        return _html_file_response(bs_path)
    dist_index = os.path.join(PROJECT_ROOT, "frontend", "dist", "index.html")
    if os.path.isfile(dist_index):
        return _html_file_response(dist_index)
    raise HTTPException(status_code=404, detail="Dashboard not found. Add dashboard/index.html or build frontend/dist.")


@app.get("/{org_slug}/login")
@app.get("/{org_slug}/login/")
def redirect_org_default_login(org_slug: str):
    """Redirect /{org_slug}/login to /{org_slug}/login/management for valid schools."""
    clean_slug = re.sub(r"[^a-z0-9-]+", "", (org_slug or "").strip().lower())
    if not clean_slug or clean_slug in RESERVED_SLUGS:
        raise HTTPException(status_code=404, detail="School login page not found.")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT slug FROM schools WHERE LOWER(slug) = LOWER(%s) LIMIT 1;", (clean_slug,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"No school found for custom URL slug '{clean_slug}'.")
        return RedirectResponse(url=f"/{row['slug']}/login/management", status_code=302)
    finally:
        cur.close()
        conn.close()


@app.get("/{org_slug}/login/{role}")
@app.get("/{org_slug}/login/{role}/")
def serve_org_role_login(org_slug: str, role: str):
    """Serve Management, Teacher, or Student login page at /{org_slug}/login/{role}."""
    clean_role = (role or "").strip().lower()
    if clean_role not in ("management", "teacher", "student"):
        raise HTTPException(status_code=404, detail="School login role must be management, teacher, or student.")
    clean_slug = re.sub(r"[^a-z0-9-]+", "", (org_slug or "").strip().lower())
    if not clean_slug or clean_slug in RESERVED_SLUGS:
        raise HTTPException(status_code=404, detail="School login page not found.")
    conn = get_conn()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id FROM schools WHERE LOWER(slug) = LOWER(%s) LIMIT 1;", (clean_slug,))
        if not cur.fetchone():
            raise HTTPException(status_code=404, detail=f"No school found for custom URL slug '{clean_slug}'.")
    finally:
        cur.close()
        conn.close()
    p = _resolve_login_page_path(clean_role)
    if p:
        return _html_file_response(p)
    raise HTTPException(status_code=404, detail=f"{clean_role.title()} login page not found at website/login_{clean_role}.html")
