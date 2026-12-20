const mysql = require('mysql2/promise');

function createPool(database) {
  return mysql.createPool({
    ...database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
  });
}

module.exports = { createPool };

