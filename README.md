# Helpdesk Ticketing System

![Version](https://img.shields.io/badge/version-1.0.0-blue.svg)
![Node](https://img.shields.io/badge/node.js-backend-green.svg)
![MongoDB](https://img.shields.io/badge/database-mongodb-brightgreen.svg)
![Express](https://img.shields.io/badge/framework-express-lightgrey.svg)
![Author](https://img.shields.io/badge/author-Krish_Patel-orange.svg)

## Project Overview

A robust, production-ready backend for a Helpdesk Ticketing System. Designed to handle the complete lifecycle of customer support requests, this API is built with Node.js, Express, and MongoDB. It features enterprise-grade architecture including strict Role-Based Access Control (RBAC), Service Level Agreement (SLA) monitoring, intelligent auto-assignment algorithms, and an integrated email notification engine.

This system was built with a strong focus on security, data integrity, and scalable modularity, serving as a comprehensive demonstration of advanced backend engineering patterns.

---

## Features List

### 🔒 Authentication & Security
- **JWT Authentication:** Secure token generation with a 7-day expiry.
- **Password Hashing:** `bcryptjs` is utilized to irreversibly hash passwords prior to database insertion.
- **RBAC Middleware:** Granular route protection enforcing `customer`, `agent`, and `admin` scopes.

### 🎫 Core Ticketing & State Machine
- **Ticket CRUD:** Full lifecycle management of support tickets.
- **RBAC Filtering:** Customers are strictly limited to viewing their own tickets; Agents and Admins have global visibility.
- **State Machine Enforcement:** Strict validation on status transitions (e.g., `open` → `in_progress` → `resolved` → `closed`). Statuses cannot arbitrarily skip logical steps.
- **Admin Privileges:** Only users with the `admin` role are permitted to permanently delete tickets.

### 💬 Comments & Internal Notes
- **Visibility Tiers:** Seamlessly attach comments to tickets.
- **Internal Notes:** Agents and Admins can create hidden `isInternal: true` notes that are completely stripped from Customer payload responses.

### 📎 File Attachments
- **Multipart Uploads:** Integrated `multer` configuration supporting local disk storage.
- **Validation:** Strict 5MB file size limit and hardcoded extension allowances (`.jpg`, `.png`, `.pdf`, `.txt`) with centralized global error handling.

### ⚙️ Advanced Features
- **SLA Tracking Engine:** Automatically calculates and stores `responseDeadline` and `resolutionDeadline` based on ticket priority (`urgent`, `high`, `medium`, `low`).
- **Admin Analytics Dashboard:** Endpoints providing high-level statistics and real-time SLA breach detection.
- **Intelligent Auto-Assignment:** A MongoDB aggregation pipeline evaluates agent workloads and dynamically assigns new tickets to the least-burdened agent.
- **Automated Email Notifications:** `Nodemailer` integration dispatching automated alerts on ticket creation, assignment, status changes, and new public comments.

---

## Local Setup Guide

Follow these steps to run the Helpdesk Ticketing System locally.

### 1. Clone the Repository
```bash
git clone https://github.com/yourusername/helpdesk-ticketing-system.git
cd helpdesk-ticketing-system
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy the example environment file and configure your credentials:
```bash
cp .env.example .env
```
Open the newly created `.env` file and populate the following fields:
- `MONGO_URI`: Your MongoDB connection string (e.g., MongoDB Atlas).
- `JWT_SECRET`: A secure, random string for signing tokens.
- `ETHEREAL_USER` & `ETHEREAL_PASS`: Create a free testing inbox at [Ethereal Email](https://ethereal.email/create) and paste the credentials here.

### 4. Start the Server
For development (with hot-reloading and development logs):
```bash
npm run dev
```
For production:
```bash
npm start
```

> [!WARNING]
> **Pre-Commit Checklist for Developers**
> Before deploying or making the repository public, ensure you have removed all testing `console.log` statements. I have left specific developer-centric logs (like Ethereal preview URLs in `services/emailService.js`) wrapped in `if (process.env.NODE_ENV === 'development')` blocks so they will not trigger in production.

---

## The Testing Playbook (Postman)

A pre-configured Postman Collection is included in the repository at `tests/postman_collection.json`. Import this file into Postman to execute the following manual testing flow. The collection utilizes Postman Environment variables to automatically extract and inject JWT tokens for you!

### Step 1: Register the Cast of Characters
Navigate to the **Auth** folder in Postman.
1. Run **Register Admin**
2. Run **Register Agent**
3. Run **Register Customer**

### Step 2: Login & Capture Tokens
1. Run **Login Admin**. *(The test script will automatically save the token to the `token_admin` variable)*.
2. Run **Login Agent**. *(Saves to `token_agent`)*.
3. Run **Login Customer**. *(Saves to `token_customer`)*.

### Step 3: Trigger Auto-Assignment & Email Notifications
Navigate to the **Tickets** folder.
1. Run **Create Ticket (Customer)**. 
   - Observe the response body. Notice that `responseDeadline` and `resolutionDeadline` were automatically generated based on the priority.
   - Notice that `assignedTo` is populated with the ID of the Agent you just registered!
2. **Check the Ethereal Inbox**: Go to [Ethereal.email](https://ethereal.email/) and log in with the credentials from your `.env`. You will see two emails: one sent to the customer acknowledging the ticket, and one sent to the agent notifying them of the assignment. *(If running in `npm run dev`, you can click the Preview URL printed directly in your terminal!)*

### Step 4: Verify RBAC Filtering
1. Run **Get All Tickets (Customer)**. You will see an array containing exactly 1 ticket.
2. If you were to copy the Admin token into the Customer request, you would see all tickets across the system.

### Step 5: Test the State Machine
1. Run **Update Ticket Status (Agent)** to change the status to `in_progress`.
2. Run **Invalid Status Transition (Agent)** attempting to move it backwards to `open`. The server will return a `400 Bad Request` enforcing the state machine transition rules.
3. Check Ethereal again: an email was dispatched notifying the customer of the status change.

### Step 6: Test Public Comments vs Internal Notes
Navigate to the **Comments** folder.
1. Run **Create Public Comment** using the Customer token. An email notification will be dispatched.
2. Run **Create Internal Note (Agent)** using the Agent token.
3. Run **List Comments (Customer)**. Notice that the Internal Note is completely stripped from the response payload, ensuring privacy.

### Step 7: Admin Analytics
Navigate to the **Admin & Analytics** folder.
1. Run **Get Analytics Overview** to see the system statistics.
2. Run **Get SLA Breaches** to view any tickets that missed their resolution deadlines.
