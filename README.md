# MERN Full Stack Authentication App

A simple MERN (MongoDB, Express, React, Node.js) application with user registration and login functionality.

## Features

- User Registration
- User Login
- JWT Authentication
- Password Hashing with bcrypt
- MongoDB Database
- React Frontend
- Express Backend

## Setup Instructions

### Prerequisites
- Node.js installed
- MongoDB Atlas account (or local MongoDB)

### Installation

1. **Install server dependencies:**
   ```bash
   cd server
   npm install
   ```

2. **Install client dependencies:**
   ```bash
   cd client
   npm install
   ```

3. **Environment Variables:**
   Make sure your `server/.env` file contains:
   ```
   MONGO_URI=your_mongodb_connection_string
   JWT_SECRET=your_jwt_secret_key
   PORT=5000
   ```

### Running the Application

#### Option 1: Run both server and client together
```bash
npm run dev
```

#### Option 2: Run separately
**Terminal 1 (Server):**
```bash
npm run server
```

**Terminal 2 (Client):**
```bash
npm run client
```

### Usage

1. Open your browser to `http://localhost:3000`
2. Fill in the registration form with name, email, and password
3. Click "Register" to create a new account
4. Use the same email and password to login
5. Check the browser console for detailed logs

### API Endpoints

- `POST /api/auth/register` - Register a new user
- `POST /api/auth/login` - Login user
- `GET /api/auth/me` - Get user profile (requires token)
- `GET /api/health` - Health check

### Troubleshooting

1. **Registration/Login fails:**
   - Check if MongoDB is connected (check server console)
   - Verify environment variables are set correctly
   - Check browser console for detailed error messages

2. **CORS errors:**
   - Make sure server is running on port 5000
   - Client should be running on port 3000

3. **Database connection issues:**
   - Verify MongoDB URI in `.env` file
   - Check MongoDB Atlas network access settings