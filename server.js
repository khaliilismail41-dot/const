import express from 'express';
import cors from 'cors';
import { initDb } from './database.js';
import apiRouter from './routes.js';

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Logger middleware
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// API Routes
app.use('/api', apiRouter);

// Basic check route
app.get('/', (req, res) => {
  res.json({ message: 'Construction Management API is running' });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('API Error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error'
  });
});

// Initialize database and start listening
async function startServer() {
  try {
    console.log('Initializing SQLite Database...');
    await initDb();
    
    app.listen(PORT, () => {
      console.log(`Express server is listening on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

startServer();
