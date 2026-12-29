"""CDL Merit – local, demo-only, read-only MT5 pilot. No trading or remote upload."""
import argparse
import hashlib
import json
import math
import sqlite3
import threading
import time
import webbrowser
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
POLL = 3
GAP = 12
HISTORY_INTERVAL = 15
START = datetime(2000, 1, 1, tzinfo=timezone.utc)
PUBLIC_FIELDS = ("ticket", "order", "time_msc", "type", "entry", "position_id",
                 "reason", "volume", "price", "commission", "swap", "profit", "fee", "symbol")
POSITION_FIELDS = ("ticket", "identifier", "time_msc", "type", "symbol", "volume",
                   "price_open", "price_current", "sl", "tp", "swap", "profit")
class PilotError(Exception):
    pass

def number(value):
    v = float(value)
    if not math.isfinite(v):
        raise PilotError("Dato no válido; captura descartada.")
    return v

def pick(obj, fields):
    d = obj._asdict()
    return {f: str(d[f]) if f in ("ticket", "order", "position_id", "identifier") else d[f]
            for f in fields if f in d}

def identity(a):
    return hashlib.sha256(f"{a.server}\0{a.login}".encode()).hexdigest()

def require_demo(mt, a):
    if a is None:
        raise PilotError("Abre MetaTrader 5 e inicia sesión en tu cuenta DEMO.")
    if a.trade_mode != mt.ACCOUNT_TRADE_MODE_DEMO:
        raise PilotError("Cuenta no demo. No se ha leído ni guardado su historial.")
    if not mt.terminal_info() or not mt.terminal_info().connected:
        raise PilotError("Terminal desconectado. No se puede verificar la cobertura.")

def capture(mt, expected, include_history):
    a = mt.account_info()
    require_demo(mt, a)
    if expected and identity(a) != expected:
        raise PilotError("Cuenta cambiada. Cierra y reinicia el piloto para cambiar de demo.")
    pos = mt.positions_get()
    if pos is None:
        raise PilotError("No se pudieron leer las posiciones.")
    deals = mt.history_deals_get(START, datetime.now(timezone.utc)) if include_history else None
    if include_history and deals is None:
        raise PilotError("Historial no disponible; no se registrará como cero operaciones.")
    b = mt.account_info()
    require_demo(mt, b)
    if identity(a) != identity(b):
        raise PilotError("Cuenta cambiada durante la consulta; datos descartados.")
    s = dict(ts=time.time(), balance=number(b.balance), equity=number(b.equity),
             profit=number(b.profit), margin=number(b.margin), free=number(b.margin_free),
             credit=number(b.credit), currency=b.currency,
             account="••••" + str(b.login)[-4:], server=b.server,
             investor=not bool(b.trade_allowed))
    return identity(b), s, [pick(p, POSITION_FIELDS) for p in pos], (
        [pick(d, PUBLIC_FIELDS) for d in deals] if include_history else None)

class Store:
    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS samples(account TEXT, ts REAL, equity REAL, balance REAL,
          PRIMARY KEY(account,ts));
        CREATE TABLE IF NOT EXISTS deals(account TEXT,ticket TEXT,payload TEXT,
          PRIMARY KEY(account,ticket));
        CREATE TABLE IF NOT EXISTS metadata(account TEXT PRIMARY KEY, history_at REAL);
        """)
    def record(self, account, snap, deals):
        with self.db:
            self.db.execute("INSERT INTO samples VALUES(?,?,?,?)",(account,snap["ts"],snap["equity"],snap["balance"]))
            if deals is not None:
                # The broker's currently returned history is authoritative for this import,
                # not proof it supplies all history since 2000.
                self.db.execute("DELETE FROM deals WHERE account=?",(account,))
                self.db.executemany("INSERT INTO deals VALUES(?,?,?)",
                    [(account,d["ticket"],json.dumps(d,allow_nan=False)) for d in deals])
                self.db.execute("INSERT OR REPLACE INTO metadata VALUES(?,?)",(account,snap["ts"]))
    def summary(self, account):
        rows = list(self.db.execute("SELECT ts,equity,balance FROM samples WHERE account=? ORDER BY ts",(account,)))
        gaps = sum(b[0]-a[0]>GAP for a,b in zip(rows,rows[1:]))
        peak = None
        dd = 0.0
        for _,eq,_ in rows:
            peak = eq if peak is None else max(peak,eq)
            if peak>0: dd=max(dd,100*(peak-eq)/peak)
        deals = [json.loads(r[0]) for r in self.db.execute("SELECT payload FROM deals WHERE account=?",(account,))]
        deals.sort(key=lambda d: (d.get("time_msc",0),d["ticket"]),reverse=True)
        trade = [d for d in deals if d.get("type") in (0,1)]
        def net(d): return sum(number(d.get(k,0)) for k in ("profit","commission","swap","fee"))
        closing = [d for d in trade if d.get("entry") in (1,2,3)]
        meta = self.db.execute("SELECT history_at FROM metadata WHERE account=?",(account,)).fetchone()
        return dict(samples=len(rows), first=rows[0][0] if rows else None,
                    observed_drawdown=round(dd,4), gaps=gaps, history_at=meta[0] if meta else None,
                    history_count=len(deals), trade_deals=len(trade), closing_deals=len(closing),
                    trade_deal_net=round(sum(net(d) for d in trade),8),
                    other_deal_net=round(sum(net(d) for d in deals if d.get("type") not in (0,1)),8),
                    sample_series=[list(r) for r in rows[-600:]], recent_deals=deals[:100])

class State:
    def __init__(self):
        self.lock=threading.Lock()
        self.value={"status":"waiting","message":"Conectando con el terminal MT5…"}
    def set(self, value):
        with self.lock: self.value=value
    def get(self):
        with self.lock: v=dict(self.value)
        if v.get("status")=="connected" and time.time()-v["snapshot"]["ts"]>GAP:
            v["status"]="stale"
            v["message"]="Última captura desactualizada; no hay cobertura actual."
        return v

def handler_factory(state):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_GET(self):
            if self.headers.get("Host") not in (f"127.0.0.1:{self.server.server_port}",f"localhost:{self.server.server_port}"):
                self.send_error(403); return
            if self.path=="/": data=(HERE/"dashboard.html").read_bytes(); typ="text/html; charset=utf-8"
            elif self.path=="/state": data=json.dumps(state.get(),allow_nan=False).encode(); typ="application/json"
            else: self.send_error(404); return
            self.send_response(200)
            self.send_header("Content-Type",typ)
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Referrer-Policy","no-referrer")
            self.send_header("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
            self.send_header("Content-Length",str(len(data)))
            self.end_headers(); self.wfile.write(data)
    return Handler

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--terminal",help="Ruta opcional a terminal64.exe")
    parser.add_argument("--no-browser",action="store_true")
    args=parser.parse_args()
    import MetaTrader5 as mt
    # Deliberately never call login(), order_send(), or any order modification.
    # User authenticates inside the official terminal; no credentials reach CDL.
    state=State()
    data_dir=Path.home()/".cdl-merit-pilot"
    data_dir.mkdir(exist_ok=True)
    store=Store(data_dir/"audit.sqlite3")
    server=ThreadingHTTPServer(("127.0.0.1",0),handler_factory(state))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f"http://127.0.0.1:{server.server_port}/"
    print("CDL Merit | Panel privado local:",url,flush=True)
    if not args.no_browser: webbrowser.open(url)
    expected=None; connected=False; last_history=0; last_data={}
    try:
        while True:
            try:
                if not connected:
                    connected=bool(mt.initialize(args.terminal,timeout=10000) if args.terminal else mt.initialize(timeout=10000))
                    if not connected: raise PilotError("No se pudo conectar al terminal. Abre MT5 e inicia sesión DEMO.")
                full=time.time()-last_history>=HISTORY_INTERVAL
                a,s,p,d=capture(mt,expected,full)
                expected=a
                store.record(a,s,d)
                if full: last_history=time.time()
                last_data=dict(snapshot=s,positions=p,metrics=store.summary(a))
                state.set(dict(status="connected",message="Cuenta DEMO conectada. Solo lectura.",**last_data))
            except PilotError as e:
                state.set(dict(status="waiting",message=str(e),**last_data))
                mt.shutdown(); connected=False
            except Exception:
                state.set(dict(status="error",message="Error de lectura o almacenamiento. Datos no verificados.",**last_data))
                mt.shutdown(); connected=False
            time.sleep(POLL)
    except KeyboardInterrupt:
        pass
    finally:
        mt.shutdown(); server.shutdown(); server.server_close(); store.db.close()

if __name__=="__main__": main()
