(() => {
  const send = (value) => window.ReactNativeWebView?.postMessage(JSON.stringify(value));
  const host = document.getElementById('terminal');
  const term = new window.Terminal({ fontSize: 14, scrollback: 3000, screenReaderMode: true, linkHandler: {activate: () => {}}, theme: { background: '#152017', foreground: '#e6eee6' } });
  const fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(host);
  let replayDone=false, writes=0;
  term.onData(data => {
    if (!replayDone || writes) return;
    let batch='';
    for (const point of data) {
      if(batch.length+point.length>65536){ send({type:'input',data:batch}); batch=''; }
      batch+=point;
    }
    if(batch)send({type:'input',data:batch});
  });
  term.onResize(({rows,cols}) => send({type:'resize',rows,cols}));
  const observer = new ResizeObserver(() => fit.fit());
  observer.observe(host);
  window.receiveWorkspaceTerminal = (frame) => {
    if (frame.type === 'output') term.write(frame.data);
    if (frame.type === 'replay') { writes++; term.write(frame.data,()=>{writes--;}); }
    if (frame.type === 'replay-done') replayDone=true;
    if (frame.type === 'reset') { replayDone=false;term.reset(); fit.fit(); send({type:'resize',rows:term.rows,cols:term.cols}); }
    if (frame.type === 'focus') term.focus();
  };
  send({type:'ready'});
  fit.fit();
})();
