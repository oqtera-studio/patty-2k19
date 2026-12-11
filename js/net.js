// Сетевой слой. Сейчас — локальная заглушка на BroadcastChannel:
// несколько вкладок одного браузера видят друг друга, как будто это мультиплеер.
//
// Контракт (его же должна реализовать будущая версия на PeerJS):
//   const net = createNet();
//   net.id                    — уникальный id этого клиента
//   net.send(msg)             — отправить сообщение всем остальным
//   net.onMessage(cb)         — cb(msg) на каждое входящее сообщение (msg.id = отправитель)
//   net.close()               — отключиться
//
// Типы сообщений (их обрабатывает game.js, сеть ничего о них не знает):
//   join  {id, nick, look, x, y, reply?}   — вошёл в комнату (reply=true: ответ новичку)
//   move  {id, x, y, tx, ty}               — идёт из (x,y) в (tx,ty)
//   say   {id, text}                       — реплика в пузыре
//   act   {id, type}                       — dance | laugh | vibe | drink | smoke
//   leave {id}

function makeId() {
  const a = new Uint8Array(6);
  (self.crypto || window.crypto).getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function createNet(room = 'patty-2k19') {
  const id = makeId();
  const listeners = [];
  let channel = null;

  try {
    channel = new BroadcastChannel(room);
    channel.onmessage = (e) => {
      const msg = e.data;
      if (!msg || msg.id === id) return;
      for (const cb of listeners) cb(msg);
    };
  } catch (err) {
    // BroadcastChannel недоступен — играем в одиночку
    channel = null;
  }

  return {
    id,
    send(msg) {
      if (!channel) return;
      try {
        channel.postMessage({ ...msg, id });
      } catch (err) {
        /* игнорируем */
      }
    },
    onMessage(cb) {
      listeners.push(cb);
    },
    close() {
      if (channel) channel.close();
      channel = null;
    },
  };
}
