import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseWorkspaceOrigin, formSessionPayload} from '../src/core/contracts';
import {createEventDecoder} from '../src/core/sse';
import {encodeTerminalFrame, isTerminalSource, parseTerminalEvent} from '../src/features/terminal/protocol';

test('workspace credentials are never sent to HTTP outside the explicit USB mode', () => {
  assert.equal(parseWorkspaceOrigin(' https://dev.example.cz:9444/ ',false),'https://dev.example.cz:9444');
  assert.throws(()=>parseWorkspaceOrigin('http://127.0.0.1:4321',false));
  assert.equal(parseWorkspaceOrigin('http://127.0.0.1:4321',true),'http://127.0.0.1:4321');
  for(const url of ['http://192.168.1.5:4321','https://user@dev.example.cz','https://dev.example.cz/a','https://dev.example.cz/?x=1','https://dev.example.cz/#fragment'])
    assert.throws(()=>parseWorkspaceOrigin(url,true),url);
});

test('the first prompt can only be sent for a selected project', () => {
  assert.deepEqual(formSessionPayload('YWJj', '  Zkontroluj projekt  '),{projectId:'YWJj',prompt:'Zkontroluj projekt'});
  assert.throws(()=>formSessionPayload('', 'hello'));
  assert.throws(()=>formSessionPayload('YWJj', '  '));
});

test('event stream survives arbitrary split of UTF-8 and CRLF frames', () => {
  const got:unknown[]=[];
  const feed=createEventDecoder(frame=>got.push(frame));
  const bytes=new TextEncoder().encode(': heartbeat\r\n\r\nevent: output\r\ndata: "Příkaz"\r\n\r\nevent: ready\ndata: {}\n\n');
  for(const byte of bytes) feed(Uint8Array.of(byte));
  assert.deepEqual(got,[{event:'output',data:'"Příkaz"'},{event:'ready',data:'{}'}]);
});

test('terminal protocol bounds the PTY size and refuses unrecognized WebView events', () => {
  assert.deepEqual(parseTerminalEvent('{"type":"input","data":"pwd\\r"}'),{type:'input',data:'pwd\r'});
  assert.equal(parseTerminalEvent('{"type":"resize","cols":1500,"rows":30}'),null);
  assert.equal(parseTerminalEvent('{"type":"navigate","url":"https://external.test"}'),null);
  assert.equal(encodeTerminalFrame({type:'output',data:'\u001b[32mok'}),'{"type":"output","data":"\\u001b[32mok"}');
});

test('Android WebMessage source trusts only the bundled terminal origin', () => {
  assert.equal(isTerminalSource('https://workspace-terminal.invalid'), true);
  assert.equal(isTerminalSource('https://workspace-terminal.invalid/'), true);
  for (const source of ['null', 'about:blank', 'https://workspace-terminal.invalid.evil.test', 'https://workspace-terminal.invalid/other'])
    assert.equal(isTerminalSource(source), false);
});
