const express = require("express");
const mysql = require("mysql");
const bodyParser = require("body-parser");
const cors = require("cors");
const path = require("path");
const session = require("express-session");

const app = express();
app.use(
  cors({
    origin: true, 
    credentials: true,
  })
);
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(
  session({
    secret: "yourSecretKey",
    resave: false,
    saveUninitialized: true,
  })
);
const receiverDB = mysql.createConnection({
  host: "localhost",
  user: "root",
  password: "tiger",
  database: "reciver", 
});

const providerDB = mysql.createConnection({
  host: "localhost",
  user: "root",
  password: "tiger",
  database: "provider",
});

receiverDB.connect((err) => {
  if (err) {
    console.error("Receiver DB connection failed:", err.message);
    process.exit(1);
  }
  console.log("Connected to Receiver database!");
});

providerDB.connect((err) => {
  if (err) {
    console.error("Provider DB connection failed:", err.message);
    process.exit(1);
  }
  console.log("Connected to Provider database!");
});
app.use(express.static(path.join(__dirname, "views")));
function receiverAuth(req, res, next) {
  if (!req.session.receiverId) {
    return res.status(401).json({ message: "Receiver login required" });
  }
  next();
}

function providerAuth(req, res, next) {
  if (!req.session.providerId) {
    return res.status(401).json({ message: "Provider login required" });
  }
  next();
}
app.get("/", (req, res) =>
  res.sendFile(path.join(__dirname, "views", "starting.html"))
);

app.get("/receiver", (req, res) =>
  res.sendFile(path.join(__dirname, "views", "receiver.html"))
);

app.get("/provider", (req, res) =>
  res.sendFile(path.join(__dirname, "views", "provider.html"))
);

app.get("/receiverhome", receiverAuth, (req, res) =>
  res.sendFile(path.join(__dirname, "views", "reciverhome.html"))
);

app.get("/providerhome", providerAuth, (req, res) =>
  res.sendFile(path.join(__dirname, "views", "providerhome.html"))
);

app.get("/view_services", (req, res) =>
  res.sendFile(path.join(__dirname, "views", "view_services.html"))
);

app.get("/request_service", receiverAuth, (req, res) =>
  res.sendFile(path.join(__dirname, "views", "request_service.html"))
);
app.get("/request_history", receiverAuth, (req, res) =>
  res.sendFile(path.join(__dirname, "views", "request_history.html"))
);

app.get("/appointments", providerAuth, (req, res) =>
  res.sendFile(path.join(__dirname, "views", "appointments.html"))
);

app.get("/provider-profile", providerAuth, (req, res) =>
  res.sendFile(path.join(__dirname, "views", "provider_profile.html"))
);
app.get("/case-status", providerAuth, (req, res) =>
  res.sendFile(path.join(__dirname, "views", "status.html"))
);
app.get("/track", providerAuth, (req, res) =>
  res.sendFile(path.join(__dirname, "views", "track.html"))
);
app.get("/receiver-case-status", receiverAuth, (req, res) =>
  res.sendFile(path.join(__dirname, "views", "receiver_status.html"))
);
app.get("/api/providers", (req, res) => {
  const role = req.query.role;
  let query = "SELECT id, fullname, email, phone, role FROM providers";
  const params = [];

  if (role) {
    query += " WHERE role = ?";
    params.push(role);
  }

  providerDB.query(query, params, (err, results) => {
    if (err) {
      console.error("Error in /api/providers:", err);
      return res.status(500).json({ message: "Database error" });
    }
    res.json(results);
  });
});
app.get("/api/receiver-roles", (req, res) => {
  providerDB.query(
    "SELECT DISTINCT role FROM providers WHERE role IS NOT NULL AND role <> ''",
    (err, results) => {
      if (err) {
        console.error("Error in /api/receiver-roles:", err);
        return res.status(500).json({ message: "Database error" });
      }
      if (!results || results.length === 0) {
        return res.json([]);
      }
      res.json(results);
    }
  );
});
app.post("/api/request-provider", receiverAuth, (req, res) => {
  const receiverId = req.session.receiverId;
  const { provider_id } = req.body;

  providerDB.query(
    "SELECT * FROM providers WHERE id = ?",
    [provider_id],
    (err, results) => {
      if (err) {
        console.error("Error fetching provider:", err);
        return res.status(500).json({ message: "Database error" });
      }
      if (results.length === 0) {
        return res.status(404).json({ message: "Provider not found" });
      }

      const provider = results[0];

      receiverDB.query(
        "INSERT INTO requests (" +
          "receiver_id, provider_id, fullname, email, phone, role, requested_at, " +
          "is_approved, stage_approved, stage_pretrial, stage_trial, stage_judgment" +
        ") VALUES (?, ?, ?, ?, ?, ?, NOW(), 0, 0, 0, 0, 0)",
        [
          receiverId,
          provider.id,
          provider.fullname,
          provider.email,
          provider.phone,
          provider.role,
        ],
        (err2) => {
          if (err2) {
            console.error("Error inserting request:", err2);
            return res.status(500).json({ message: "Database error" });
          }
          res.json({ message: "Request sent!" });
        }
      );
    }
  );
});
app.get("/api/provider-appointments", providerAuth, (req, res) => {
  const providerId = req.session.providerId;

  receiverDB.query(
    "SELECT req.id, req.is_approved, " +
      "r.fullname AS receiver_name, r.email AS receiver_email, " +
      "r.phone AS receiver_phone, req.role AS requested_role, req.requested_at " +
      "FROM requests req JOIN receivers r ON req.receiver_id = r.id " +
      "WHERE req.provider_id = ? ORDER BY req.requested_at DESC",
    [providerId],
    (err, results) => {
      if (err) {
        console.error("Error in /api/provider-appointments:", err);
        return res.status(500).json({ message: "Database error" });
      }
      res.json(results);
    }
  );
});
app.post("/api/approve-appointment/:id", providerAuth, (req, res) => {
  const requestId = parseInt(req.params.id, 10);
  if (isNaN(requestId)) {
    return res.status(400).json({ message: "Invalid request id" });
  }

  console.log("Approve request id:", requestId);

  const updateSql =
    "UPDATE requests SET is_approved = 1, stage_approved = 1 WHERE id = ?";

  receiverDB.query(updateSql, [requestId], (err, result) => {
    if (err) {
      console.error("Error in /api/approve-appointment:", err);
      return res.status(500).json({ message: "Database error during update" });
    }

    console.log("Approve UPDATE result:", result);

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Request not found" });
    }

    receiverDB.query(
      "SELECT id, is_approved, stage_approved FROM requests WHERE id = ?",
      [requestId],
      (err2, rows) => {
        if (err2) {
          console.error("Error reading back approved row:", err2);
          return res
            .status(500)
            .json({ message: "Approved, but failed to read back" });
        }
        console.log("Approved row after update:", rows[0]);
        res.json({ success: true, row: rows[0] });
      }
    );
  });
});
app.get("/api/approved-appointments", providerAuth, (req, res) => {
  receiverDB.query(
    "SELECT req.id, r.fullname AS receiver_name, r.email AS receiver_email, " +
      "r.phone AS receiver_phone, req.role AS requested_role, req.requested_at " +
      "FROM requests req JOIN receivers r ON req.receiver_id = r.id " +
      "WHERE req.is_approved = 1 " +
      "ORDER BY req.requested_at DESC",
    [],
    (err, results) => {
      if (err) {
        console.error("Error in /api/approved-appointments:", err);
        return res.status(500).json({ message: "Database error" });
      }
      res.json(results);
    }
  );
});
app.get("/api/receiver-requests", receiverAuth, (req, res) => {
  const receiverId = req.session.receiverId;

  receiverDB.query(
    "SELECT id, fullname AS provider_name, email AS provider_email, " +
      "phone AS provider_phone, role AS requested_role, requested_at, " +
      "is_approved, stage_approved, stage_pretrial, stage_trial, stage_judgment " +
      "FROM requests WHERE receiver_id = ? ORDER BY requested_at DESC",
    [receiverId],
    (err, results) => {
      if (err) {
        console.error("Error in /api/receiver-requests:", err);
        return res.status(500).json({ message: "Database error" });
      }
      res.json(results);
    }
  );
});
app.get("/api/case-status/:id", providerAuth, (req, res) => {
  const requestId = req.params.id;

  receiverDB.query(
    "SELECT stage_approved, stage_pretrial, stage_trial, stage_judgment " +
      "FROM requests WHERE id = ?",
    [requestId],
    (err, results) => {
      if (err) {
        console.error("Error in GET /api/case-status/:id:", err);
        return res.status(500).json({ message: "Database error" });
      }
      if (results.length === 0) {
        return res.status(404).json({ message: "Request not found" });
      }
      res.json(results[0]);
    }
  );
});
app.get("/api/receiver-case-status/:id", receiverAuth, (req, res) => {
  const requestId = req.params.id;
  const receiverId = req.session.receiverId;

  receiverDB.query(
    "SELECT stage_approved, stage_pretrial, stage_trial, stage_judgment " +
      "FROM requests WHERE id = ? AND receiver_id = ?",
    [requestId, receiverId],
    (err, results) => {
      if (err) {
        console.error("Error in GET /api/receiver-case-status/:id:", err);
        return res.status(500).json({ message: "Database error" });
      }
      if (results.length === 0) {
        return res.status(404).json({ message: "Request not found for this receiver" });
      }
      res.json(results[0]);
    }
  );
});
app.post("/api/case-status/:id", providerAuth, (req, res) => {
  const requestId = req.params.id;
  const { stage } = req.body; 

  const stageMap = {
    approved: "stage_approved",
    pretrial: "stage_pretrial",
    trial: "stage_trial",
    judgment: "stage_judgment",
  };

  const column = stageMap[stage];
  if (!column) {
    return res.status(400).json({ message: "Invalid stage" });
  }

  const sql = `UPDATE requests SET ${column} = 1 WHERE id = ?`;

  receiverDB.query(sql, [requestId], (err, result) => {
    if (err) {
      console.error("Error in POST /api/case-status/:id:", err);
      return res.status(500).json({ message: "Database error" });
    }
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Request not found" });
    }
    res.json({ success: true });
  });
});
app.post("/receiver-signup", (req, res) => {
  const { fullname, email, phone, password } = req.body;

  if (!fullname || !email || !phone || !password) {
    return res.status(400).json({ message: "All fields are required" });
  }

  receiverDB.query(
    "INSERT INTO receivers (fullname, email, phone, password) VALUES (?, ?, ?, ?)",
    [fullname, email, phone, password],
    (err, result) => {
      if (err) {
        console.error("Receiver signup error:", err);
        return res.status(500).json({ message: "Signup failed" });
      }

      req.session.receiverId = result.insertId;
      res.json({ message: "Signup successful", redirect: "/receiverhome" });
    }
  );
});
app.post("/receiver-login", (req, res) => {
  const { email, password } = req.body;

  console.log("Receiver login attempt:", email);

  if (!email || !password) {
    return res.status(400).json({ message: "Email and password required" });
  }

  receiverDB.query(
    "SELECT * FROM receivers WHERE email = ? AND password = ?",
    [email, password],
    (err, results) => {
      if (err) {
        console.error("Receiver login DB error:", err);
        return res.status(500).json({ message: "Database error" });
      }

      if (results.length === 0) {
        return res.status(401).json({ message: "Invalid email or password" });
      }

      req.session.receiverId = results[0].id;
      console.log("Receiver login success, id =", results[0].id);
      res.json({ message: "Login successful!", redirect: "/receiverhome" });
    }
  );
});
app.post("/provider-login", (req, res) => {
  const { email, password } = req.body;

  providerDB.query(
    "SELECT * FROM providers WHERE email = ? AND password = ?",
    [email, password],
    (err, results) => {
      if (err) {
        console.error("Provider login DB error:", err);
        return res.status(500).json({ message: "Database error" });
      }
      if (results.length > 0) {
        req.session.providerId = results[0].id;
        res.json({ message: "Login successful!", redirect: "/providerhome" });
      } else {
        res.status(401).json({ message: "Invalid email or password" });
      }
    }
  );
});
app.get("/receiver-logout", (req, res) => {
  req.session.destroy(() => res.redirect("/receiver"));
});

app.get("/provider-logout", (req, res) => {
  req.session.destroy(() => res.redirect("/provider"));
});
const PORT = 5000;
app.listen(PORT, () =>
  console.log(`Server running on http://localhost:${PORT}`)
);
