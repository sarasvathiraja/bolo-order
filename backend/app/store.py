"""MongoDB access. Every document carries distributor_id, so one deployment
can serve many distributors, each with its own catalogue, retailers and
learned vocabulary."""
import datetime as dt
import threading

from pymongo import ASCENDING, DESCENDING, MongoClient, ReturnDocument
from pymongo.errors import DuplicateKeyError

from . import lang, seed
from .engine import Catalogue, units_of

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
PAYMENT_STATUS = "Recorded manually"  # never "verified": no bank or UPI check is made
STALE_ORDER = "This order changed; please reload it and try again."
OPEN = ("Ready for billing", "Needs review", "Waiting for retailer")  # placed, not yet billed or rejected


class Overpayment(ValueError):
    """A payment larger than the shop's dues: refused, so the excess is never silently lost."""


def now():
    return dt.datetime.now(dt.timezone.utc)


class Store:
    def __init__(self, db, distributor_id: str = seed.DISTRIBUTOR["id"]):
        self.db = db
        self.did = distributor_id
        # Stock check and order insert run as one step, so two retailers can't both take the last units.
        # One process here; with several instances this becomes a MongoDB transaction.
        self.order_lock = threading.RLock()

    @classmethod
    def connect(cls, url: str, name: str = "bolo_order"):
        if url.startswith("mongomock"):  # in-memory database for quick local runs without MongoDB
            import mongomock
            return cls(mongomock.MongoClient(tz_aware=True)[name])
        return cls(MongoClient(url, serverSelectionTimeoutMS=5000, tz_aware=True)[name])

    # ---------- setup ----------
    def seed_if_empty(self):
        """Seed sample data only on a brand-new database. Never wipes existing data."""
        self.ensure_indexes()
        if not self.db.distributors.count_documents({"id": self.did}):
            self.reset()
        self.db.distributors.update_one({"id": self.did, "upi_id": {"$exists": False}},  # databases from before UPI
                                        {"$set": {"upi_id": seed.DISTRIBUTOR["upi_id"]}})
        lang.set_brands([p["brand"] for p in self.products()])

    def ensure_indexes(self):
        """Unique keys stop duplicates (double seeding, double 'haan'); others keep reads fast."""
        d = self.db
        d.products.create_index([("distributor_id", ASCENDING), ("sku", ASCENDING)], unique=True)
        d.staff.create_index([("distributor_id", ASCENDING), ("username", ASCENDING)], unique=True)
        d.retailers.create_index([("distributor_id", ASCENDING), ("id", ASCENDING)], unique=True)
        d.orders.create_index([("distributor_id", ASCENDING), ("id", ASCENDING)], unique=True)
        d.orders.create_index([("distributor_id", ASCENDING), ("idempotency_key", ASCENDING)], unique=True)
        d.orders.create_index([("distributor_id", ASCENDING), ("status", ASCENDING), ("created_at", DESCENDING)])
        d.messages.create_index([("distributor_id", ASCENDING), ("retailer_id", ASCENDING), ("at", ASCENDING)])
        d.conversations.create_index([("distributor_id", ASCENDING), ("retailer_id", ASCENDING)], unique=True)

    def reset(self):
        for c in ("distributors", "products", "retailers", "aliases", "orders", "conversations",
                  "messages", "counters", "usage", "handoffs", "payments", "reminders"):
            self.db[c].delete_many({"distributor_id": self.did} if c != "distributors" else {"id": self.did})
        self.ensure_indexes()
        self.db.distributors.insert_one({**seed.DISTRIBUTOR, "policy": "auto"})
        self.db.products.insert_many([{**p, "distributor_id": self.did} for p in seed.product_docs()])
        self.db.retailers.insert_many([{**r, "seed_last": r["last"], "distributor_id": self.did} for r in seed.RETAILERS])
        self.db.counters.insert_one({"distributor_id": self.did, "_id": f"{self.did}:order", "seq": 1000})
        lang.set_brands([p[3] for p in seed.PRODUCTS])

    # ---------- reads ----------
    def distributor(self):
        return self.db.distributors.find_one({"id": self.did}, {"_id": 0, "owner_env_pw": 0})

    def set_policy(self, policy: str):
        self.db.distributors.update_one({"id": self.did}, {"$set": {"policy": policy}})

    def match_threshold(self) -> float:
        """The product/pack match confidence bar for this distributor (0.6-0.95, default 0.8)."""
        from .engine import CONFIDENCE_BAR
        return (self.distributor() or {}).get("match_threshold", CONFIDENCE_BAR)

    def set_match_threshold(self, bar: float):
        self.db.distributors.update_one({"id": self.did}, {"$set": {"match_threshold": bar}})

    def set_upi(self, upi_id: str):
        self.db.distributors.update_one({"id": self.did}, {"$set": {"upi_id": upi_id}})

    def upsert_products(self, products):
        """Add new SKUs, update existing ones (price, stock, names, aliases). Nothing is deleted."""
        added = updated = 0
        for p in products:
            r = self.db.products.update_one({"distributor_id": self.did, "sku": p["sku"]},
                                            {"$set": {**p, "distributor_id": self.did}}, upsert=True)
            added += bool(r.upserted_id)
            updated += not r.upserted_id
        lang.set_brands([p["brand"] for p in self.products()])
        return added, updated

    def record_payment(self, rid, amount, by=None, *, mode=None, reference=None, paid_on=None, notes=None, key=None,
                       by_username=None):
        """Lower dues in one atomic update. More than is due (beyond ₹1 rounding) is refused with Overpayment;
        within the ₹1 slack dues go to zero, never negative.
        Each payment gets an ID (PAY-0001) and is marked "Recorded manually": nothing here checks it with a bank.
        With an idempotency key, the same submission twice records one payment (the second returns the first)."""
        with self._pay_lock:
            if key:
                prev = self.db.payments.find_one({"distributor_id": self.did, "idempotency_key": key}, {"_id": 0})
                if prev:
                    if prev["retailer_id"] != rid or abs(prev["amount"] - amount) > 0.001:
                        raise ValueError("This payment form was already used for a different payment. Open it again.")
                    r = self.db.retailers.find_one({"distributor_id": self.did, "id": rid}, {"_id": 0})
                    return {**r, "payment": prev, "duplicate": True}
            # Refuse more than is due (₹1 slack for rounding) in the same atomic step, so no money goes unrecorded.
            r = self.db.retailers.find_one_and_update(
                {"distributor_id": self.did, "id": rid, "outstanding": {"$gte": amount - 1}},
                [{"$set": {"outstanding": {"$max": [0, {"$subtract": ["$outstanding", amount]}]},
                           # money received clears the oldest (overdue) dues first
                           "overdue": {"$max": [0, {"$subtract": [{"$ifNull": ["$overdue", 0]}, amount]}]}}}],
                projection={"_id": 0}, return_document=ReturnDocument.BEFORE)  # BEFORE: the filter no longer matches after
            if r:
                r = {**r, "outstanding": max(0, r.get("outstanding", 0) - amount), "overdue": max(0, (r.get("overdue") or 0) - amount)}
            else:
                cur = self.db.retailers.find_one({"distributor_id": self.did, "id": rid}, {"outstanding": 1})
                if cur:
                    raise Overpayment(f"That is more than the ₹{cur.get('outstanding', 0):,.0f} due. Check the amount.")
            if r:
                at = now()
                doc = {"distributor_id": self.did, "id": self.next_payment_id(), "retailer_id": rid, "amount": amount,
                       "at": at, "by": by, "by_username": by_username, "mode": mode, "reference": reference or None,
                       "paid_on": paid_on or at.astimezone(IST).date().isoformat(), "notes": notes or None,
                       "status": PAYMENT_STATUS, "outstanding_after": r.get("outstanding", 0)}
                if key:
                    doc["idempotency_key"] = key
                self.db.payments.insert_one(doc)
                doc.pop("_id", None)
                r["payment"] = doc
        return r

    def open_orders(self, exclude=None):
        q = {"distributor_id": self.did, "status": {"$in": list(OPEN)}}
        if exclude:
            q["id"] = {"$ne": exclude}
        return list(self.db.orders.find(q, {"_id": 0, "id": 1, "retailer_id": 1, "lines": 1, "total": 1}))

    def catalogue(self, exclude_order=None) -> Catalogue:
        """Products with stock = on hand minus what open orders have already committed."""
        products = list(self.db.products.find({"distributor_id": self.did, "active": {"$ne": False}}, {"_id": 0}))
        by_sku = {p["sku"]: p for p in products}
        for o in self.open_orders(exclude_order):
            for ln in o["lines"]:
                p = by_sku.get(ln.get("sku"))
                if p and not ln.get("removed") and ln.get("qty"):
                    p["stock"] -= units_of(p, ln["qty"], ln["unit"])
        return Catalogue(products)

    def set_product_active(self, sku, active: bool) -> bool:
        """Remove a product from ordering (or bring it back). Kept on file so past orders still show its name."""
        r = self.db.products.update_one({"distributor_id": self.did, "sku": sku}, {"$set": {"active": active}})
        return bool(r.matched_count)

    def products(self):
        return list(self.db.products.find({"distributor_id": self.did}, {"_id": 0}).sort("name"))

    def retailers(self):
        return list(self.db.retailers.find({"distributor_id": self.did}, {"_id": 0}))

    def retailer(self, rid, exclude_order=None):
        """Retailer with 'open' = value of orders placed but not yet billed (counts against credit)."""
        r = self.db.retailers.find_one({"distributor_id": self.did, "id": rid}, {"_id": 0})
        if r:
            r["open"] = sum(o["total"] for o in self.open_orders(exclude_order) if o["retailer_id"] == rid)
        return r

    def retailer_by_phone(self, phone):
        return self.db.retailers.find_one({"distributor_id": self.did, "phone": phone}, {"_id": 0})

    def bill(self, order, cat):
        """On billing, the order value moves to the retailer's outstanding and stock leaves the shelf."""
        self.db.retailers.update_one({"distributor_id": self.did, "id": order["retailer_id"]},
                                     {"$inc": {"outstanding": order["total"]}})
        for ln in order["lines"]:
            if ln.get("sku") and not ln.get("removed"):
                self.db.products.update_one({"distributor_id": self.did, "sku": ln["sku"]},
                                            {"$inc": {"stock": -units_of(cat.get(ln["sku"]), ln["qty"], ln["unit"])}})

    def set_stock(self, sku, stock):
        self.db.products.update_one({"distributor_id": self.did, "sku": sku}, {"$set": {"stock": stock}})

    def set_last_order(self, rid, last):
        self.db.retailers.update_one({"distributor_id": self.did, "id": rid}, {"$set": {"last": last}})

    def learned(self, rid=None):
        q = {"distributor_id": self.did}
        if rid:
            q["retailer_id"] = rid
        return list(self.db.aliases.find(q, {"_id": 0}))

    def add_alias(self, rid, phrase, sku, by="operator"):
        self.db.aliases.update_one({"distributor_id": self.did, "retailer_id": rid, "phrase": phrase},
                                   {"$set": {"sku": sku, "approved_by": by, "at": now()}}, upsert=True)

    # ---------- staff accounts (passwords stored only as salted hashes) ----------
    def staff_user(self, username):
        return self.db.staff.find_one({"distributor_id": self.did, "username": (username or "").lower()}, {"_id": 0})

    def list_staff(self):
        return list(self.db.staff.find({"distributor_id": self.did}, {"_id": 0, "pw": 0}).sort("username", 1))

    def has_real_staff(self):
        return bool(self.db.staff.count_documents({"distributor_id": self.did, "active": True, "demo": {"$ne": True}}))

    def add_staff(self, username, name, role, pw_hash, demo=False):
        """Returns False if the username is taken."""
        try:
            self.db.staff.insert_one({"distributor_id": self.did, "username": username.lower(), "name": name, "role": role,
                                      "pw": pw_hash, "active": True, "demo": demo, "created_at": now()})
            return True
        except DuplicateKeyError:
            return False

    def set_staff(self, username, **fields):
        return self.db.staff.update_one({"distributor_id": self.did, "username": username.lower()}, {"$set": fields}).matched_count

    def owner_env_marker(self):
        """Salted hash of the OPERATOR_PASSWORD last applied to the "owner" account (None before the first)."""
        return (self.db.distributors.find_one({"id": self.did}, {"owner_env_pw": 1}) or {}).get("owner_env_pw")

    def set_owner_env_marker(self, pw_hash):
        self.db.distributors.update_one({"id": self.did}, {"$set": {"owner_env_pw": pw_hash}})

    def add_audit(self, oid, event):
        self.db.orders.update_one({"distributor_id": self.did, "id": oid}, {"$push": {"audit": {"at": now(), "event": event}}})

    def audit_len(self, oid):
        o = self.order(oid)
        return len(o["audit"]) if o else 0

    def sign_audit(self, oid, user, since):
        """Record who did an action (name and role) on every audit entry it added."""
        n = self.audit_len(oid)
        if n > since:
            by = f"{user['name']} ({user['role']})"
            self.db.orders.update_one({"distributor_id": self.did, "id": oid},
                                      {"$set": {f"audit.{i}.by": by for i in range(since, n)}})

    # ---------- conversation state ----------
    def conversation(self, rid):
        c = self.db.conversations.find_one({"distributor_id": self.did, "retailer_id": rid}, {"_id": 0})
        return c or {"retailer_id": rid, "mode": "idle", "draft": None, "q": None, "key": None,
                     "submitted": None, "card": 0, "engine": None, "raw": None}

    def save_conversation(self, conv):
        self.db.conversations.replace_one({"distributor_id": self.did, "retailer_id": conv["retailer_id"]},
                                          {**conv, "distributor_id": self.did}, upsert=True)

    # Replies are translated by Sarvam when a key is set (main.py plugs it in), else by built-in templates.
    translate = staticmethod(lang.tr)

    def language(self, rid):
        c = self.db.conversations.find_one({"distributor_id": self.did, "retailer_id": rid}, {"lang": 1})
        if c and c.get("lang"):
            return c["lang"]
        r = self.db.retailers.find_one({"distributor_id": self.did, "id": rid}, {"lang": 1})
        return (r or {}).get("lang", "hinglish")

    def add_message(self, rid, who, text, extra=None):
        extra = dict(extra or {})
        if who == "bot":  # replies are written in Hinglish once and translated here (Tamil, Hindi)
            lg = self.language(rid)
            if lg != "hinglish":
                extra["source_text"], text = text, self.translate(text, lg)
                if extra.get("speech"):
                    extra["speech"] = self.translate(extra["speech"], lg)
                if extra.get("buttons"):
                    extra["buttons"] = lang.tr_buttons(extra["buttons"], lg)
            extra["lang"] = lg
        doc = {"distributor_id": self.did, "retailer_id": rid, "who": who, "text": text, "at": now(), **extra}
        self.db.messages.insert_one(doc)
        doc.pop("_id", None)
        return doc

    def messages(self, rid, limit=200):
        return list(self.db.messages.find({"distributor_id": self.did, "retailer_id": rid}, {"_id": 0})
                    .sort("at", 1).limit(limit))

    # ---------- orders ----------
    def next_order_id(self):
        c = self.db.counters.find_one_and_update({"_id": f"{self.did}:order"}, {"$inc": {"seq": 1}},
                                                 return_document=ReturnDocument.AFTER, upsert=True)
        return f"BO-{c['seq']}"

    def order_by_key(self, key):
        return self.db.orders.find_one({"distributor_id": self.did, "idempotency_key": key}, {"_id": 0})

    def insert_order(self, order):
        """Returns False if an order with the same idempotency key already exists."""
        try:
            self.db.orders.insert_one({**order, "distributor_id": self.did})
            return True
        except DuplicateKeyError:
            return False

    def order(self, oid):
        return self.db.orders.find_one({"distributor_id": self.did, "id": oid}, {"_id": 0})

    def orders(self):
        return list(self.db.orders.find({"distributor_id": self.did}, {"_id": 0}).sort("created_at", -1))

    def save_order(self, order, expect_status=None):
        """Compare-and-set on the order's revision (and status, if expect_status is given): every save bumps `rev`,
        so a save based on an older read (two desk edits at once, an edit during export) is refused, not lost."""
        rev = order.get("rev", 0)
        q = {"distributor_id": self.did, "id": order["id"]}
        q["$or"] = [{"rev": rev}, {"rev": {"$exists": False}}] if rev == 0 else [{"rev": rev}]
        if expect_status:
            q["status"] = expect_status
        if not self.db.orders.replace_one(q, {**order, "rev": rev + 1, "distributor_id": self.did}).matched_count:
            raise ValueError(STALE_ORDER)
        order["rev"] = rev + 1

    # ---------- usage (for cost per order) ----------
    def log_usage(self, rid, kind, amount=1.0, order_key=None):
        self.db.usage.insert_one({"distributor_id": self.did, "retailer_id": rid, "kind": kind,
                                  "amount": amount, "key": order_key, "at": now()})

    def usage_totals(self):
        out = {}
        for u in self.db.usage.find({"distributor_id": self.did}):
            out[u["kind"]] = out.get(u["kind"], 0) + u["amount"]
        return out

    # ---------- handoff requests (retailer asked to talk to a person) ----------
    def add_handoff(self, rid, name, text):
        hid = f"H-{self.db.handoffs.count_documents({'distributor_id': self.did}) + 1}"
        self.db.handoffs.insert_one({"distributor_id": self.did, "id": hid, "retailer_id": rid, "retailer_name": name,
                                     "text": text, "status": "open", "at": now()})
        return hid

    def handoffs(self):
        return list(self.db.handoffs.find({"distributor_id": self.did}, {"_id": 0}).sort("at", -1))

    def resolve_handoff(self, hid):
        return self.db.handoffs.update_one({"distributor_id": self.did, "id": hid},
                                           {"$set": {"status": "resolved", "resolved_at": now()}}).matched_count

    def retailer_orders(self, rid, limit=3):
        return list(self.db.orders.find({"distributor_id": self.did, "retailer_id": rid}, {"_id": 0})
                    .sort("created_at", -1).limit(limit))

    # ---------- setup: payment IDs, activity log, product vocabulary, staff checks ----------
    _pay_lock = threading.Lock()  # idempotency check and insert as one step (one process; see order_lock)

    def next_payment_id(self):
        c = self.db.counters.find_one_and_update({"_id": f"{self.did}:payment"},
                                                 {"$inc": {"seq": 1}, "$setOnInsert": {"distributor_id": self.did}},
                                                 return_document=ReturnDocument.AFTER, upsert=True)
        return f"PAY-{c['seq']:04d}"

    def payment(self, pid):
        return self.db.payments.find_one({"distributor_id": self.did, "id": pid}, {"_id": 0})

    def set_payment_receipt(self, pid, text):
        self.db.payments.update_one({"distributor_id": self.did, "id": pid}, {"$set": {"receipt": text}})

    def log_activity(self, kind, text, user=None, ref=None):
        """Who changed what outside orders (products, settings, staff, payments). Orders keep their own audit trail.
        Kept across a demo reset, so the reset itself stays on record."""
        doc = {"distributor_id": self.did, "kind": kind, "text": text, "ref": ref, "at": now(),
               "by": f"{user['name']} ({user['role']})" if user else None, "by_username": (user or {}).get("username")}
        self.db.activity.insert_one(doc)

    def activity(self, kind=None, username=None, ref=None, limit=100):
        q = {"distributor_id": self.did}
        if kind:
            q["kind"] = kind
        if username:
            q["by_username"] = username
        if ref:
            q["ref"] = ref
        return list(self.db.activity.find(q, {"_id": 0, "distributor_id": 0}).sort("at", -1).limit(limit))

    def product(self, sku):
        return self.db.products.find_one({"distributor_id": self.did, "sku": sku}, {"_id": 0})

    def product_order_counts(self, sku):
        """How many orders mention this product, and how many of those are still open."""
        q = {"distributor_id": self.did, "lines": {"$elemMatch": {"sku": sku, "removed": {"$ne": True}}}}
        return self.db.orders.count_documents(q), self.db.orders.count_documents({**q, "status": {"$in": list(OPEN)}})

    def set_product_aliases(self, sku, aliases):
        return self.db.products.update_one({"distributor_id": self.did, "sku": sku}, {"$set": {"aliases": aliases}}).matched_count

    def remove_learned(self, rid, phrase):
        return self.db.aliases.delete_one({"distributor_id": self.did, "retailer_id": rid, "phrase": phrase}).deleted_count

    def active_owners(self):
        return [u["username"] for u in self.db.staff.find({"distributor_id": self.did, "role": "owner", "active": True},
                                                          {"username": 1})]
