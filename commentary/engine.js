// Standalone browser commentary adapter. Feed authoritative race events from the game.
export class CommentaryEngine {
 constructor(db,{onCaption=()=>{},onSpeaking=()=>{}}={}){this.db=db;this.language=db.defaultLanguage;this.locked=false;this.enabled=false;this.volume=.85;this.onCaption=onCaption;this.onSpeaking=onSpeaking;this.last=new Map();this.lastSpoken=-Infinity;this.queue=[];this.busy=false;this.generation=0;this.timer=null;this.watchdog=null;this.nextGap=3000;this.pronunciations=new Map();this.phase=null;this.phases=["PRE_RACE","COUNTDOWN","START","EARLY_RACE","MID_RACE","FINAL_SPRINT","FINISH","CELEBRATION","FIREWORKS","CLOSING"];this.phaseRules={"INTRO":["PRE_RACE"],"COUNTDOWN":["COUNTDOWN"],"START":["START"],"HALFWAY":["MID_RACE"],"FINAL_200":["FINAL_SPRINT"],"FINAL_100":["FINAL_SPRINT"],"FINAL_50":["FINAL_SPRINT"],"FINAL_SPRINT":["FINAL_SPRINT"],"WINNER":["FINISH","CELEBRATION"],"CHAMPION":["CELEBRATION"],"PODIUM":["CELEBRATION"],"FIREWORKS_START":["FIREWORKS"],"FIREWORKS_CELEBRATION":["FIREWORKS"],"SUMMARY":["FINISH","CLOSING"],"TOURNAMENT_CLOSE":["CLOSING"]};}
 listVoices(language=this.language){const locale=this.db.supportedLanguages[language];return locale?(globalThis.speechSynthesis?.getVoices()||[]).filter(v=>v.lang.split('-')[0].toLowerCase()===locale.split('-')[0].toLowerCase()).map(v=>({id:v.voiceURI,name:v.name,lang:v.lang})):[];}
 setBroadcastVoices({main=null,co=null}={}){if(this.locked)return false;const ids=this.listVoices().map(v=>v.id);if([main,co].some(v=>v!==null&&!ids.includes(v)))return false;this.broadcastVoices={language:this.language,main,co};return true;}
 selectBroadcastVoice(voices,style){const locale=this.db.supportedLanguages[this.language];const matching=voices.filter(v=>v.lang.split('-')[0].toLowerCase()===locale.split('-')[0].toLowerCase());const config=this.broadcastVoices?.language===this.language?this.broadcastVoices:null;return matching.find(v=>v.voiceURI===config?.[style==='ANALYTICAL'?'co':'main'])||matching.find(v=>v.voiceURI===config?.main)||matching.find(v=>v.lang.toLowerCase()===locale.toLowerCase())||matching[0];}
 setMusicDucking(handler){if(typeof handler!=='function'&&handler!==null)return false;this.musicDucking=handler;return true;}
 notifySpeaking(value){try{this.musicDucking?.(value?.25:1);}catch{}this.onSpeaking(value);}
 setLanguage(lang){if(this.locked||!this.db.supportedLanguages[lang])return false;this.language=lang;return true;}
 beginRace(){if(this.locked)return false;this.stop();this.locked=true;this.phase=null;this.last.clear();this.recentTemplates=[];this.variantHistory?.clear();this.lastSpoken=-Infinity;this.nextGap=0;return true;}
 endRace(){if(this.busy||this.queue.length)return false;this.locked=false;return true;}
 setEnabled(value){this.enabled=Boolean(value);if(!this.enabled)this.stop();}
 stop(){clearTimeout(this.timer);clearTimeout(this.watchdog);this.timer=null;this.watchdog=null;this.generation++;this.queue=[];this.busy=false;this.current=null;this.activeKey=null;globalThis.speechSynthesis?.cancel();this.notifySpeaking(false);}
 setVolume(v){if(Number.isFinite(v))this.volume=Math.max(0,Math.min(1,v));}
 setPronunciation(name,spoken,language=this.language){if(this.locked||!this.db.supportedLanguages[language]||typeof name!=='string'||!name.trim()||typeof spoken!=='string'||!spoken.trim())return false;this.pronunciations.set(language+':'+name,spoken);return true;}
 speechText(text){const entries=[...this.pronunciations].filter(([k])=>k.startsWith(this.language+':')).map(([k,v])=>[k.slice(this.language.length+1),v]).sort((a,b)=>b[0].length-a[0].length);if(!entries.length)return text;const lookup=new Map(entries);const escape=s=>Array.from(s,c=>String.fromCharCode(92)+'u{'+c.codePointAt(0).toString(16)+'}').join('');const pattern=new RegExp('(?<![\\p{L}\\p{N}])(?:'+entries.map(([k])=>escape(k)).join('|')+')(?![\\p{L}\\p{N}])','gu');return text.replace(pattern,m=>lookup.get(m));}
 setPhase(phase){if(!this.locked||!this.phases.includes(phase)||this.phases.indexOf(phase)<this.phases.indexOf(this.phase))return false;this.phase=phase;this.queue=this.queue.filter(q=>!this.phaseRules[q.event]||this.phaseRules[q.event].includes(phase));return true;}
 emit(event,fields={},meta={}){
 if(!this.locked||!this.enabled)return false;
 if(this.phase&&this.phaseRules[event]&&!this.phaseRules[event].includes(this.phase))return false;
 const perf=this.db.performancePolicy?.events?.[event];if(perf){if(meta.measuredData!==true|| (perf.requireConfirmed&&meta.officialFinish!==true))return false;const value=fields[perf.metric];if(!Number.isFinite(value)||value<0)return false;if(perf.metric==='progress'&&value>100)return false;if(perf.metric==='rank'&&(!Number.isInteger(value)||value<1||value>7))return false;if(perf.metric==='positions'&&(!Number.isInteger(value)||value<1||value>6))return false;}
 
 if(event.startsWith('LOCATION')&&meta.verifiedLocation!==true)return false;
 if(event.includes('WINNER')&&meta.officialWinner!==true)return false;
 if(event==='SPEED_RECORD'&&(!Number.isFinite(fields.speed)||fields.speed<0))return false;
 const isLocation=event.startsWith('LOCATION');const loc=isLocation?this.db.locations.find(l=>l.name===fields.location||l.names?.[this.language]===fields.location):null;
 if(isLocation&&(!loc||loc.verified!==true||meta.verifiedLocation!==true))return false;
 if(event==='LOCATION_VISIBLE'&&meta.cameraVisible!==true)return false;
 const variants=(loc?this.db.locationCommentary?.[loc.id]?.[event]?.[this.language]:null)||this.db.commentaryVariants?.[event]?.[this.language]||[this.db.events[event]?.[this.language]].filter(Boolean);if(!variants.length)return false;
 this.variantHistory??=new Map();const variantKey=this.language+':'+event+':'+(loc?.id||'');const previous=this.variantHistory.get(variantKey);const recent=this.recentTemplates||[];const opening=t=>t.includes(': ')?t.split(': ')[0]:'';const recentOpenings=recent.slice(-5).map(opening).filter(Boolean);const fresh=variants.filter(t=>t!==previous&&!recent.includes(t));const candidates=fresh.length?fresh:variants.filter(t=>t!==previous);const base=candidates.length?candidates:variants;const natural=base.filter(t=>!opening(t)||!recentOpenings.includes(opening(t)));const pool=natural.length?natural:base;const template=pool[Math.floor(Math.random()*pool.length)];
 const text=template.replace(/\{(\w+)\}/g,(_,k)=>fields[k]==null?'':String(fields[k]));
 if([...template.matchAll(/\{(\w+)\}/g)].some(m=>fields[m[1]]==null||String(fields[m[1]]).trim()===''))return false;
 const now=performance.now(),key=event+':'+(fields.player||'')+':'+(fields.location||'');
 if(now-(this.last.get(key)??-Infinity)<(event.startsWith('LOCATION')?60000:12000))return false;
 const priority=isLocation?(this.db.locationPolicy?.priority??30):(this.db.commentaryPolicy.priority[event]??50);
 const style=meta.style||this.db.commentaryVariants?.[event]?.style||({START:'POWERFUL',WINNER:'POWERFUL',PLAYER_WINNER_REPRESENTATION:'POWERFUL',OVERTAKE:'EXCITED',SPEED_RECORD:'EXCITED',SPRINT:'FAST',INTRO:'CALM'}[event]||'NORMAL');
 const intensity=Number.isFinite(meta.intensity)&&meta.measuredData===true?Math.max(1,Math.min(5,Math.round(meta.intensity))):null;
 const emotionalStyle=meta.style?style: intensity!==null&&['OVERTAKE','LEAD_BATTLE','POSITION_BATTLE','CLOSE_BATTLE','FINAL_DUEL','FINAL_SPRINT','SPRINT','LEAD_UNDER_PRESSURE','COUNTER_OVERTAKE'].includes(event)?['CALM','NORMAL','BUILDUP','POWERFUL','EXCITED'][intensity-1]:style;
 if(this.db.battlePolicy?.events?.includes(event)&&meta.measuredData!==true)return false;
 if(this.db.tournamentPolicy?.officialResultEvents?.includes(event)&&meta.officialResult!==true)return false;
 const environment={MORNING_MODE:'morning',AFTERNOON_MODE:'afternoon',NIGHT_MODE:'night'};
 if(environment[event]&&meta.timeMode!==environment[event])return false;
 if(event==='RAIN_MODE'&&meta.weatherMode!=='rain')return false;
 if(event.startsWith('FIREWORKS_')&&(meta.timeMode!=='night'||meta.fireworksActive!==true))return false;
 this.variantHistory.set(variantKey,template);if(this.queue.some(q=>q.key===key)||this.activeKey===key)return false;
 if(priority<=30&&(this.busy||this.queue.length||now-this.lastSpoken<8000))return false;
 this.queue.push({event,text,template,priority,style:emotionalStyle,now,key});this.queue.sort((a,b)=>b.priority-a.priority||a.now-b.now);this.queue=this.queue.slice(0,3);this.drain();return true;
 }
 drain(){if(this.busy||!this.enabled)return;const now=performance.now();this.queue=this.queue.filter(x=>now-x.now<8000);if(!this.queue.length)return;
 const gap=this.queue[0].priority>=90?Math.min(this.nextGap,700):this.nextGap;const wait=Math.max(0,gap-(now-this.lastSpoken));if(wait){if(this.timer===null){const g=this.generation;this.timer=setTimeout(()=>{this.timer=null;if(g===this.generation)this.drain()},wait);}return;}clearTimeout(this.timer);this.timer=null;
 const item=this.queue.shift();this.recentTemplates=[...(this.recentTemplates||[]),item.template].filter(Boolean).slice(-20);this.activeKey=item.key;this.nextGap=({CALM:3500,DRAMATIC:3000,ANALYTICAL:2800,NORMAL:2500,BUILDUP:1800,FAST:1200,POWERFUL:1500,EXCITED:1400}[item.style]??2500);this.last.set(item.key,now);this.onCaption(item.text);const synth=globalThis.speechSynthesis,locale=this.db.supportedLanguages[this.language];const voices=synth?.getVoices()||[];const voice=this.selectBroadcastVoice(voices,item.style);if(!voice||!globalThis.SpeechSynthesisUtterance){this.activeKey=null;this.lastSpoken=now;this.drain();return;}
 const u=new SpeechSynthesisUtterance(this.speechText(item.text));u.voice=voice;u.lang=voice.lang;const [rate,pitch,volume]=this.db.voiceProfiles[item.style]||this.db.voiceProfiles.NORMAL;u.rate=rate;u.pitch=pitch;u.volume=volume*this.volume;this.busy=true;this.current=u;this.notifySpeaking(true);const g=this.generation;const done=()=>{if(g!==this.generation||this.current!==u)return;clearTimeout(this.watchdog);this.watchdog=null;this.current=null;this.activeKey=null;this.busy=false;this.lastSpoken=performance.now();this.notifySpeaking(false);this.drain();};u.onend=done;u.onerror=done;this.watchdog=setTimeout(()=>{if(g===this.generation&&this.current===u){synth.cancel();done();}},Math.max(15000,Math.min(60000,item.text.length*180)));try{synth.speak(u)}catch{done();}
 }
}
export async function loadCommentary(options){const response=await fetch(new URL('./database.json',import.meta.url));if(!response.ok)throw Error('Commentary database unavailable');return new CommentaryEngine(await response.json(),options);}
