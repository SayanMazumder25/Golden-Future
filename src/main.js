import { createApp } from 'vue';
import App from './App.vue';
import './index.css';

const app = createApp(App);

app.config.errorHandler = (err) => {
  console.error('Golden Future error:', err);
};

app.mount('#root');
