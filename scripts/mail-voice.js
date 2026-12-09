import {checkFileSize} from "./mail-files.js";

const noMic="Микрофон недоступен. Откройте Foundry через HTTPS или localhost и разрешите доступ к микрофону.";

async function microphone(audio) {
  if(!navigator.mediaDevices?.getUserMedia)throw new Error(noMic);
  try{return await navigator.mediaDevices.getUserMedia({audio});}
  catch(error){
    if(error.name==="NotAllowedError")throw new Error("Разрешите доступ к микрофону в браузере или в настройках системы.");
    if(["NotFoundError","OverconstrainedError"].includes(error.name))throw new Error("Микрофон не найден. Выберите доступное устройство в настройках мессенджера.");
    if(error.name==="NotReadableError")throw new Error("Не удалось открыть микрофон. Проверьте подключение и доступ к устройству.");
    throw error;
  }
}
export async function listMicrophones(select, selected, requestAccess=false) {
  const devices=navigator.mediaDevices;
  if(requestAccess){
    const probe=await microphone(true);
    for(const track of probe.getTracks())track.stop();
  }
  const inputs=(await devices?.enumerateDevices?.() ?? []).filter(d=>d.kind==="audioinput" && d.deviceId && d.deviceId!=="default");
  select.replaceChildren(new Option("По умолчанию","default"),new Option("Отключён","off"));
  inputs.forEach((d,i)=>select.add(new Option(d.label || "Микрофон "+(i+1),d.deviceId)));
  if(![...select.options].some(o=>o.value===selected))select.add(new Option("Выбранный микрофон недоступен",selected));
  select.value=selected;
}

export class VoiceRecording {
  constructor(onReady,onError,onLevel){
    this.onReady=onReady;
    this.onError=onError;
    this.onLevel=onLevel;
  }
  async start(device){
    if(device==="off")throw new Error("Микрофон отключён в настройках звука.");
    if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)throw new Error(noMic);
    checkFileSize(1);
    const stream=await microphone(device==="default"?true:{deviceId:{exact:device}});
    this.stream=stream;
    if(this.cancelled){this.release();return;}
    try {
      const mimeType=["audio/webm;codecs=opus","audio/ogg;codecs=opus","audio/mp4"].find(type=>MediaRecorder.isTypeSupported(type));
      const recorder=new MediaRecorder(stream,mimeType?{mimeType,audioBitsPerSecond:32000}:{audioBitsPerSecond:32000});
      this.recorder=recorder;
      const chunks=[];
      let size=0;
      recorder.ondataavailable=event=>{
        if(!event.data.size || this.cancelled)return;
        size+=event.data.size;
        try {checkFileSize(size);chunks.push(event.data);}
        catch(error){this.cancel();this.onError(error);}
      };
      recorder.onerror=()=>{this.cancel();this.onError(new Error("Запись прервалась. Проверьте подключение микрофона."));};
      recorder.onstop=()=>{
        this.release();
        if(this.cancelled)return;
        const type=(recorder.mimeType || chunks[0]?.type || "audio/webm").split(";")[0];
        const ext=type==="audio/mp4"?"m4a":type.split("/")[1];
        const file=new File(chunks,"Голосовое сообщение."+ext,{type});
        this.onReady(file,(Date.now()-this.started)/1000);
      };
      this.started=Date.now();
      recorder.start(500);
      this.monitor(stream);
    }catch(error){this.release();throw error;}
  }
  monitor(stream){
    if(!this.onLevel || !window.AudioContext)return;
    try{
      const context=this.meterContext=new AudioContext();
      const analyser=context.createAnalyser();
      analyser.fftSize=1024;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples=new Float32Array(analyser.fftSize);
      let level=0;
      this.meterTimer=setInterval(()=>{
        analyser.getFloatTimeDomainData(samples);
        let energy=0;
        for(const sample of samples)energy+=sample*sample;
        const db=10*Math.log10(Math.max(1e-10,energy/samples.length));
        level=Math.max(level*0.68,Math.min(1,Math.max(0,(db+55)/45)));
        this.onLevel(level);
      },50);
      if(context.state==="suspended")context.resume().catch(()=>{});
    }catch{this.releaseMeter();}
  }
  releaseMeter(){
    clearInterval(this.meterTimer);
    if(this.meterContext && this.meterContext.state!=="closed")this.meterContext.close().catch(()=>{});
    this.meterContext=null;
    this.onLevel?.(0);
  }
  release(){this.releaseMeter();for(const track of this.stream?.getTracks() ?? [])track.stop();}
  stop(){if(this.recorder?.state==="recording")this.recorder.stop();}
  cancel(){this.cancelled=true;this.stop();this.release();}
}

export async function transcribe(blob) {
  const rate=16000;
  const decoder=new OfflineAudioContext(1,1,rate);
  const audio=await decoder.decodeAudioData(await blob.arrayBuffer());
  const samples=audio.getChannelData(0);
  await import("../assets/speech/vosk-0.0.8.js");
  const model=new globalThis.Vosk.Model(new URL("../assets/speech/ru-0.22.tar.gz",import.meta.url).href,-1);
  let recognizer,timer;
  try {
    return await new Promise((resolve,reject)=>{
      const resetTimer=()=>{
        clearTimeout(timer);
        timer=setTimeout(()=>reject(new Error("Распознавание не отвечает. Повторите попытку.")),180000);
      };
      resetTimer();
      model.on("error",event=>reject(new Error(event.error)));
      model.on("load",event=>{
        if(!event.result){reject(new Error("Не удалось загрузить модель русской речи."));return;}
        try {
          recognizer=new model.KaldiRecognizer(rate);
          recognizer.setWords(true);
          const words=[];
          let offset=0,finishing=false;
          function advance(event){
            try{
              resetTimer();
              for(const token of event?.result?.result ?? [])words.push({word:token.word,start:token.start,end:token.end});
              if(finishing){resolve(words);return;}
              if(offset>=samples.length){finishing=true;recognizer.retrieveFinalResult();return;}
              const chunk=samples.subarray(offset,offset+rate);
              offset+=chunk.length;
              recognizer.acceptWaveformFloat(chunk,rate);
            }catch(error){reject(error);}
          }
          recognizer.on("result",advance);
          recognizer.on("partialresult",advance);
          recognizer.on("error",e=>reject(new Error(e.error)));
          advance();
        }catch(error){reject(error);}
      });
    });
  }finally{clearTimeout(timer);recognizer?.remove();model.terminate();}
}
