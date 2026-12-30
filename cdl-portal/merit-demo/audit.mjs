// Isolated demo. All rules are illustrative and all accounts synthetic.
// Never use this module to award a real evaluation; provider reconciliation is required.
export const sampleRules = Object.freeze({ initialBalance:10000, profitTargetPct:5, dailyLossPct:3, totalLossPct:6, minTradingDays:5, maxGapMinutes:60 });
const validNumber = n => typeof n === 'number' && Number.isFinite(n);
export function evaluate(s, r=sampleRules) {
  const valid = Array.isArray(s?.days) && s.days.length>0 && s.days.every(d=>validNumber(d.startBalance)&&validNumber(d.endBalance)&&validNumber(d.trades)&&d.trades>=0&&Array.isArray(d.equity)&&d.equity.length&&d.equity.every(validNumber));
  if(!valid) return {state:'review',reason:'No hay datos verificables.'};
  const days=s.days;
  const totalLoss=Math.max(0,...days.flatMap(d=>d.equity.map(e=>(r.initialBalance-e)/r.initialBalance*100)));
  const dailyLoss=Math.max(0,...days.flatMap(d=>d.equity.map(e=>(d.startBalance-e)/r.initialBalance*100)));
  const last=days.at(-1), profit=(last.endBalance-r.initialBalance)/r.initialBalance*100;
  const tradingDays=days.filter(d=>d.trades>0).length;
  const gap = s.complete!==true || days.some(d=>d.complete!==true || !validNumber(d.maxGapMinutes) || d.maxGapMinutes>r.maxGapMinutes);
  const breach=dailyLoss>r.dailyLossPct || totalLoss>r.totalLossPct;
  const met=profit>=r.profitTargetPct && tradingDays>=r.minTradingDays && !gap && !breach;
  return {state:breach?'failed':gap?'review':met?'eligible':'progress',profit,dailyLoss,totalLoss,tradingDays,balance:last.endBalance,equity:last.equity.at(-1),trades:days.reduce((a,d)=>a+d.trades,0),gap,breach,met,awardAllowed:false};
}
export function fixture(scenario='consistent') {
  const ends = scenario==='progress'?[10060,10120,10200]:[10080,10150,10240,10370,10530];
  const days=ends.map((end,i)=>{
    const start=i?ends[i-1]:10000;
    let low=start-45-i*10;
    if(scenario==='breach'&&i===2) low=start-350;
    return {startBalance:start,endBalance:end,trades:2+i%3,equity:[start,low,start+(end-start)*.55,end],complete:scenario!=='gap'||i!==2,maxGapMinutes:scenario==='gap'&&i===2?180:15};
  });
  return {source:'synthetic',accountId:'DEMO-SIM-001',complete:scenario!=='gap',days};
}
