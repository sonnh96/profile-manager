const { EventEmitter } = require('events');

function createEventBus() {
  return new EventEmitter();
}

module.exports = { createEventBus };
