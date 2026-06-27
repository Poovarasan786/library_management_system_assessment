const express = require("express");
const mysql = require("mysql2");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());
app.use(cors());

const SECRET = "librarysecret";

const db = mysql.createConnection({
    host: "localhost",
    user: "root",
    password: "library_pass",
    database: "database.sql"
});

db.connect(err => {
    if (err) throw err;
    console.log("MySQL Connected");
});

function auth(req, res, next) {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({message:"No token"});
    
    try {
        const decoded = jwt.verify(token.split(" ")[1], SECRET);
        req.user = decoded;
        next();
    } catch {
        res.status(401).json({message:"Invalid token"});
    }
}

function librarian(req,res,next){
    if(req.user.role !== "librarian"){
        return res.status(403).json({message:"Access denied"});
    }
    next();
}

function member(req,res,next){
    if(req.user.role !== "member"){
        return res.status(403).json({message:"Access denied"});
    }
    next();
}

app.post("/api/auth/register", async (req,res)=>{
    const {name,email,password}=req.body;

    const hash = await bcrypt.hash(password,10);

    db.query(
        "INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)",
        [name,email,hash,"member"],
        (err)=>{
            if(err) return res.status(400).json({message:"Email exists"});
            res.json({message:"Registered"});
        }
    );
});

app.post("/api/auth/login",(req,res)=>{
    const {email,password}=req.body;

    db.query("SELECT * FROM users WHERE email=?", [email], async(err,result)=>{
        if(result.length===0) return res.status(404).json({message:"User not found"});

        const user=result[0];
        const valid=await bcrypt.compare(password,user.password);

        if(!valid) return res.status(401).json({message:"Wrong password"});

        const token=jwt.sign(
            {id:user.id,role:user.role},
            SECRET,
            {expiresIn:"1d"}
        );

        res.json({token});
    });
});

app.post("/api/books", auth, librarian, (req,res)=>{
    const {title,author,isbn,category,quantity}=req.body;

    db.query(
        "INSERT INTO books(title,author,isbn,category,quantity,availableQuantity) VALUES(?,?,?,?,?,?)",
        [title,author,isbn,category,quantity,quantity],
        err=>{
            if(err) return res.status(400).json({message:"Insert failed"});
            res.json({message:"Book added"});
        }
    );
});

app.get("/api/books",(req,res)=>{
    db.query("SELECT * FROM books",(err,result)=>{
        res.json(result);
    });
});

app.put("/api/books/:id", auth, librarian, (req,res)=>{
    const {title,author}=req.body;
    db.query(
        "UPDATE books SET title=?, author=? WHERE id=?",
        [title,author,req.params.id],
        ()=>res.json({message:"Updated"})
    );
});

app.delete("/api/books/:id", auth, librarian, (req,res)=>{
    db.query(
        "DELETE FROM books WHERE id=?",
        [req.params.id],
        ()=>res.json({message:"Deleted"})
    );
});

app.get("/api/members", auth, librarian, (req,res)=>{
    db.query(
        "SELECT id,name,email FROM users WHERE role='member'",
        (err,result)=>res.json(result)
    );
});

app.delete("/api/members/:id", auth, librarian, (req,res)=>{
    db.query(
        "DELETE FROM users WHERE id=?",
        [req.params.id],
        ()=>res.json({message:"Member deleted"})
    );
});

app.post("/api/books/:id/borrow", auth, member, (req,res)=>{
    const bookId=req.params.id;

    db.query("SELECT * FROM books WHERE id=?", [bookId], (err,result)=>{
        const book=result[0];

        if(book.availableQuantity<=0){
            return res.status(400).json({message:"Book unavailable"});
        }

        db.query(
            "INSERT INTO borrow_records(member_id,book_id) VALUES(?,?)",
            [req.user.id,bookId]
        );

        db.query(
            "UPDATE books SET availableQuantity=availableQuantity-1 WHERE id=?",
            [bookId]
        );

        res.json({message:"Borrowed"});
    });
});

app.post("/api/books/:id/return", auth, member, (req,res)=>{
    const bookId=req.params.id;

    db.query(
        "UPDATE borrow_records SET status='returned', returnDate=NOW() WHERE member_id=? AND book_id=? AND status='borrowed'",
        [req.user.id,bookId]
    );

    db.query(
        "UPDATE books SET availableQuantity=availableQuantity+1 WHERE id=?",
        [bookId]
    );

    res.json({message:"Returned"});
});

app.get("/api/members/me/books", auth, member, (req,res)=>{
    db.query(
        `SELECT books.title, books.author
         FROM borrow_records
         JOIN books ON books.id = borrow_records.book_id
         WHERE borrow_records.member_id=? AND borrow_records.status='borrowed'`,
        [req.user.id],
        (err,result)=>res.json(result)
    );
});

app.listen(5000, ()=>console.log("Server Running"));