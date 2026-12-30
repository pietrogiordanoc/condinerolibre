import json
import tempfile
import threading
import time
import unittest
from collections import namedtuple
from pathlib import Path
from types import SimpleNamespace
from urllib.request import urlopen, Request
from urllib.error import HTTPError
from http.server import ThreadingHTTPServer
import pilot

Deal=namedtuple("Deal","ticket order time_msc type entry position_id reason volume price commission swap profit fee symbol")
Position=namedtuple("Position","ticket identifier time_msc type symbol volume price_open price_current sl tp swap profit")
class FakeMT:
    ACCOUNT_TRADE_MODE_DEMO=0
    def __init__(self):
        self.account=SimpleNamespace(trade_mode=0,server="Demo-Test",login=12345,balance=10000,equity=9950,profit=-50,margin=100,margin_free=9850,credit=0,currency="USD",trade_allowed=True)
        self.connected=True; self.history_calls=0; self.position_calls=0
        self.deals=[Deal(22,33,1,1,1,99,0,1,100,-2,-1,50,-.5,"TEST"),Deal(23,0,2,2,0,0,0,0,0,0,0,10000,0,"")]
    def account_info(self): return self.account
    def terminal_info(self): return SimpleNamespace(connected=self.connected)
    def positions_get(self):
        self.position_calls+=1
        return [Position(1,2,3,0,"TEST",1,100,99,0,0,0,-50)]
    def history_deals_get(self,*args): self.history_calls+=1; return self.deals

class Tests(unittest.TestCase):
    def test_demo_reads(self):
        mt=FakeMT(); key,s,p,d=pilot.capture(mt,None,True)
        self.assertEqual(s["equity"],9950); self.assertEqual(s["account"],"••••2345")
        self.assertEqual(p[0]["ticket"],"1"); self.assertEqual(d[0]["fee"],-.5)
        self.assertNotIn("login",s)
    def test_real_and_contest_refused(self):
        for mode in (1,2):
            mt=FakeMT();mt.account.trade_mode=mode
            with self.assertRaises(pilot.PilotError): pilot.capture(mt,None,True)
            self.assertEqual(mt.history_calls,0); self.assertEqual(mt.position_calls,0)
    def test_disconnected(self):
        mt=FakeMT();mt.connected=False
        with self.assertRaises(pilot.PilotError): pilot.capture(mt,None,True)
    def test_changed_account(self):
        mt=FakeMT()
        with self.assertRaises(pilot.PilotError): pilot.capture(mt,"wrong",True)
        self.assertEqual(mt.history_calls,0)
    def test_history_error(self):
        mt=FakeMT();mt.deals=None
        with self.assertRaises(pilot.PilotError): pilot.capture(mt,None,True)
    def test_history_not_requested(self):
        mt=FakeMT();_,_,_,d=pilot.capture(mt,None,False)
        self.assertIsNone(d);self.assertEqual(mt.history_calls,0)
    def test_metrics_and_persistence(self):
        mt=FakeMT();key,s,p,d=pilot.capture(mt,None,True)
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"test.db";store=pilot.Store(path)
            s["ts"]=100;s["equity"]=10000;store.record(key,s,d)
            s["ts"]=120;s["equity"]=9500;store.record(key,s,d);store.db.close()
            store=pilot.Store(path);a=store.summary(key)
            self.assertEqual(a["samples"],2);self.assertEqual(a["gaps"],1)
            self.assertEqual(a["observed_drawdown"],5);self.assertEqual(a["history_count"],2)
            self.assertEqual(a["trade_deal_net"],46.5);self.assertEqual(a["other_deal_net"],10000)
            self.assertEqual(a["closing_deals"],1);self.assertEqual(store.summary("else")["samples"],0)
            store.db.close()
    def test_web_host_and_state(self):
        state=pilot.State();server=ThreadingHTTPServer(("127.0.0.1",0),pilot.handler_factory(state))
        t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
        url=f"http://127.0.0.1:{server.server_port}"
        try:
            self.assertIn(b"Auditor",urlopen(url+"/").read())
            self.assertEqual(json.load(urlopen(url+"/state"))["status"],"waiting")
            with self.assertRaises(HTTPError) as err: urlopen(Request(url+"/state",headers={"Host":"external.invalid"}))
            self.assertEqual(err.exception.code,403)
            state.set({"status":"connected","snapshot":{"ts":time.time()-30}})
            self.assertEqual(json.load(urlopen(url+"/state"))["status"],"stale")
        finally: server.shutdown();server.server_close()
if __name__=="__main__": unittest.main()
