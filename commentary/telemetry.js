// V8: adapter for authoritative, ordered race snapshots. No live connection is assumed.
export class RaceTelemetryBridge {
 constructor(engine){this.engine=engine;this.reset();}
 reset(){this.raceId=null;this.sequence=-1;this.players=new Map();this.leader=null;this.finished=new Set();this.winner=null;this.thresholds=new Set();this.summary=false;this.environment={};this.leaderHistory=[];this.storyEvents=new Set();this.battleHistory=new Map();this.previousLeader=null;this.officialPodium=null;this.championAnnounced=false;this.identities=new Map();this.representationAnnounced=new Set();}
 begin(raceId){if(!raceId||this.raceId!==null||!this.engine.beginRace())return false;const identities=new Map(this.identities);this.reset();this.identities=identities;this.raceId=raceId;this.engine.setPhase('START');this.engine.emit('START');return true;}
 registerIdentity(p){if(!p||typeof p.id!=='string'||!p.id||p.registrationVerified!==true||this.raceId!==null)return false;const country=this.engine.db.countries.find(c=>c.code===p.countryCode);if(!country)return false;const state=p.stateCode?this.engine.db.malaysiaStates.find(c=>c.code===p.stateCode):null;if(p.stateCode&&(country.code!=='MY'||!state))return false;this.identities.set(p.id,{country,state});return true;}
 representation(id){const p=this.identities.get(id),l=this.engine.language;if(!p||!p.country[l])return null;return p.state?.[l]?p.state[l]+', '+p.country[l]:p.country[l];}
 ingest(s){
 if(!s||this.raceId===null||s.raceId!==this.raceId||!Number.isSafeInteger(s.sequence)||s.sequence<=this.sequence||!Array.isArray(s.players))return false;
 const valid=s.players.filter(p=>p&&typeof p.id==='string'&&Number.isInteger(p.rank)&&p.rank>0&&p.rank<=7);
 if(new Set(valid.map(p=>p.id)).size!==valid.length||new Set(valid.map(p=>p.rank)).size!==valid.length)return false;
 this.sequence=s.sequence;if(s.phase!==undefined)this.engine.setPhase(s.phase);const name=p=>String(p.name||('Kayak '+(p.kayakNumber||p.id)));
 const emit=(e,f,m)=>this.engine.emit(e,f,m);
 const leader=valid.find(p=>p.rank===1);
 const env=s.environment||{};const modeEvents={morning:'MORNING_MODE',afternoon:'AFTERNOON_MODE',night:'NIGHT_MODE'};
 if(modeEvents[env.timeMode]&&env.timeMode!==this.environment.timeMode)emit(modeEvents[env.timeMode],{},{timeMode:env.timeMode});
 if(env.weatherMode==='rain'&&this.environment.weatherMode!=='rain')emit('RAIN_MODE',{},{weatherMode:'rain'});
 if(env.timeMode==='night'&&env.fireworksActive===true&&this.environment.fireworksActive!==true)emit('FIREWORKS_START',{},{timeMode:'night',fireworksActive:true});
 this.environment={...env};
 const racing=valid.filter(p=>p.status==='racing'&&Number.isFinite(p.remainingM)&&p.remainingM>=0&&Number.isFinite(p.speedKmh)&&p.speedKmh>=0).sort((a,b)=>a.rank-b.rank);
 const battle=(event,a,b,extra={})=>{const key=event+':'+a.id+':'+b.id;const last=this.battleHistory.get(key);if(last!==undefined&&s.sequence-last<3)return;const gap=Math.abs(a.remainingM-b.remainingM);const intensity=gap<=1?5:gap<=3?4:3;if(emit(event,{player:name(a),opponent:name(b),gap:Math.round(gap*10)/10,...extra},{measuredData:true,intensity}))this.battleHistory.set(key,s.sequence);};
 for(let i=0;i<racing.length-1;i++){const a=racing[i],b=racing[i+1];if(b.rank!==a.rank+1||a.remainingM>b.remainingM)continue;const gap=b.remainingM-a.remainingM;if(gap>5)continue;const oldA=this.players.get(a.id),oldB=this.players.get(b.id);if(a.rank===1&&a.remainingM<=100&&s.phase==='FINAL_SPRINT')battle('FINAL_DUEL',a,b);else if(a.rank===1&&racing[2]?.rank===3&&racing[2].remainingM>=b.remainingM&&racing[2].remainingM-a.remainingM<=5)battle('THREE_WAY_BATTLE',a,b,{third:name(racing[2])});else if(a.rank===1&&oldA?.remainingM!=null&&oldB?.remainingM!=null&&oldB.remainingM-oldA.remainingM>gap+1&&b.speedKmh>a.speedKmh)battle('LEAD_UNDER_PRESSURE',a,b);else battle(a.rank===1?'LEAD_BATTLE':'POSITION_BATTLE',a,b);}
 if(leader&&this.leader&&leader.id!==this.leader&&leader.id===this.previousLeader){const old= racing.find(p=>p.id===this.leader);if(old&&racing.includes(leader)&&Math.abs(old.remainingM-leader.remainingM)<=5)battle('COUNTER_OVERTAKE',leader,old);}
 if(leader&&this.leader&&leader.id!==this.leader)this.previousLeader=this.leader;
 if(leader&&this.leader&&this.leader!==leader.id)emit('LEADER_CHANGED',{player:name(leader)});
 if(leader&&this.leader!==leader.id){if(this.leaderHistory.includes(leader.id))emit('LEAD_REGAINED',{player:name(leader)},{measuredData:true});this.leaderHistory.push(leader.id);this.leader=leader.id;}
 for(const p of valid){
 const prev=this.players.get(p.id),player=name(p);const initialRank=prev?.initialRank??p.rank,worstRank=Math.max(prev?.worstRank??p.rank,p.rank),bestRank=Math.min(prev?.bestRank??p.rank,p.rank);const gained=worstRank-p.rank;
 if(prev&&p.status==='racing'&&gained>=3&&!this.storyEvents.has('comeback:'+p.id)){if(emit('COMEBACK',{player,positions:gained,rank:p.rank},{measuredData:true,intensity:4}))this.storyEvents.add('comeback:'+p.id);}
 if(prev&&p.status==='racing'&&prev.rank-p.rank>=2)emit('POSITIONS_GAINED',{player,positions:prev.rank-p.rank},{measuredData:true});
 if(prev&&p.rank<prev.rank&&p.status==='racing'){
 const passed=valid.find(q=>q.id!==p.id&&this.players.get(q.id)?.rank<p.rank+ (prev.rank-p.rank)&&q.rank>p.rank&&this.players.get(q.id)?.rank<prev.rank);
 if(passed)emit('OVERTAKE',{player,opponent:name(passed)});
 }
 if(prev&&Number.isFinite(p.speedKmh)&&p.speedKmh>=0&&p.speedKmh>prev.bestSpeed+.05)emit('SPEED_RECORD',{player,speed:Math.round(p.speedKmh*10)/10});
 const bestSpeed=Math.max(prev?.bestSpeed??0,Number.isFinite(p.speedKmh)&&p.speedKmh>=0?p.speedKmh:0);
 if(p.status==='finished'&&p.finishConfirmed===true&&!this.finished.has(p.id)){this.finished.add(p.id);emit('FINISH',{player});}
 this.players.set(p.id,{name:player,remainingM:Number.isFinite(p.remainingM)&&p.remainingM>=0?p.remainingM:null,rank:p.rank,initialRank,worstRank,bestRank,bestSpeed,positionsGained:initialRank-p.rank,finished:this.finished.has(p.id)});
 }
 if(leader&&Number.isFinite(leader.remainingM)&&leader.remainingM>=0){
 for(const n of [200,100,50])if(leader.remainingM<=n&&!this.thresholds.has(n)){this.thresholds.add(n);if(leader.remainingM>n/2)emit('DISTANCE_REMAINING',{distance:Math.round(leader.remainingM)});}
 }
 if(s.location?.verified===true&&typeof s.location.name==='string'&&this.engine.db.locations.some(l=>l.verified===true&&l.name===s.location.name))emit('LOCATION_PASS',{location:s.location.name},{verifiedLocation:true});
 if(s.officialWinnerId&&!this.winner){const p=valid.find(x=>x.id===s.officialWinnerId&&x.finishConfirmed===true&&x.status==='finished');if(p){this.winner=p.id;this.engine.setPhase('FINISH');const representation=this.representation(p.id);if(!representation||!emit('PLAYER_WINNER_REPRESENTATION',{player:name(p),representation},{officialWinner:true}))emit('WINNER',{player:name(p)},{officialWinner:true});}}
 if(s.status==='complete'&&this.winner&&!this.summary){if(emit('SUMMARY'))this.summary=true;}
 if(s.status==='complete'&&this.winner&&s.officialResult===true&&Array.isArray(s.officialPodiumIds)&&s.officialPodiumIds.length===3&&new Set(s.officialPodiumIds).size===3&&s.officialPodiumIds[0]===this.winner){const podium=s.officialPodiumIds.map(id=>valid.find(p=>p.id===id&&p.status==='finished'&&p.finishConfirmed===true));if(podium.every(Boolean)){this.engine.setPhase('CELEBRATION');if(!this.officialPodium&&emit('PODIUM',{gold:name(podium[0]),silver:name(podium[1]),bronze:name(podium[2])},{officialResult:true}))this.officialPodium=[...s.officialPodiumIds];if(s.tournamentStage==='GRAND_FINAL'&&!this.championAnnounced&&(this.representation(podium[0].id)&&emit('CHAMPION_REPRESENTATION',{player:name(podium[0]),representation:this.representation(podium[0].id)},{officialResult:true})||emit('CHAMPION',{player:name(podium[0]),tournament:String(s.tournamentName||'MDE eSPORTS ARENA')},{officialResult:true})))this.championAnnounced=true;}}

 return true;
 }
 getRaceStory(){return {raceId:this.raceId,winnerId:this.winner,podiumIds:this.officialPodium?[...this.officialPodium]:null,winnerStory:this.winner?{id:this.winner,...this.players.get(this.winner)}:null,leaderHistory:[...this.leaderHistory],players:[...this.players].map(([id,p])=>({id,...p})).sort((a,b)=>a.rank-b.rank)};}
 end(){if(!this.engine.endRace())return false;this.reset();return true;}
}
