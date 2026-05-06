const { createApp } = require('./app');

const port = process.env.PORT || 8081;
const app = createApp();

app.listen(port, '127.0.0.1', () => console.log(`wizwar backend listening on 127.0.0.1:${port}`));
