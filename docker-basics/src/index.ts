import express, { Request, Response } from "express";

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());

// Health check
app.get("/", (req: Request, res: Response) => {
    res.json({
        message: "Server is running!",
    });
});

// Example API route
app.get("/api/users", (req: Request, res: Response) => {
    res.json({
        users: [
            { id: 1, name: "John" },
            { id: 2, name: "Jane" },
        ],
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});