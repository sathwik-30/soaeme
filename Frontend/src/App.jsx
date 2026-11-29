import { useEffect, useState } from "react";
import "./App.css";

const API_BASE = "http://localhost:8080";

// =====================================================
// JWT HELPERS
// =====================================================

function decodeJwt(token) {
  try {
    const payload = token.split(".")[1];

    const base64 = payload
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      "="
    );

    return JSON.parse(atob(padded));
  } catch (error) {
    console.error("JWT decode error:", error);
    return {};
  }
}

function getRoleFromToken(token) {
  const payload = decodeJwt(token);

  const rawRole = payload.role || payload.authorities || "USER";
  const normalizedRole = Array.isArray(rawRole)
    ? String(rawRole[0] || "USER")
    : String(rawRole);

  return normalizedRole
    .toUpperCase()
    .replace(/^ROLE_/, "");
}

// Use browser local date instead of UTC date
function getLocalDate() {
  const date = new Date();

  const year = date.getFullYear();
  const month = String(
    date.getMonth() + 1
  ).padStart(2, "0");
  const day = String(
    date.getDate()
  ).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

async function parseResponseJson(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

// =====================================================
// APP
// =====================================================

function App() {
  // ===================================================
  // AUTH
  // ===================================================

  const [token, setToken] = useState(
    localStorage.getItem("token")
  );

  // Always derive the UI role from the signed-in token first.
  // This prevents a stale localStorage role from showing USER actions to admins.
  const [role, setRole] = useState(() => {
    const savedToken = localStorage.getItem("token");
    return savedToken
      ? getRoleFromToken(savedToken)
      : String(localStorage.getItem("role") || "USER")
          .toUpperCase()
          .replace(/^ROLE_/, "");
  });

  const [username, setUsername] = useState(
    localStorage.getItem("username") || ""
  );

  // Login
  const [loginUsername, setLoginUsername] =
    useState("");

  const [loginPassword, setLoginPassword] =
    useState("");

  // Simple arithmetic CAPTCHA for login and registration
  const [mathCaptcha, setMathCaptcha] = useState(null);
  const [captchaInput, setCaptchaInput] = useState("");

  const loadMathCaptcha = async () => {
    try {
      const response = await fetch(`${API_BASE}/auth/captcha`);
      if (!response.ok) throw new Error("Unable to load CAPTCHA");
      const challenge = await response.json();
      setMathCaptcha(challenge);
      setCaptchaInput("");
    } catch (captchaError) {
      console.error("CAPTCHA load error:", captchaError);
      setError("Unable to load CAPTCHA. Please refresh the page.");
    }
  };

  useEffect(() => {
    if (!token) loadMathCaptcha();
  }, [token]);

  // Registration
  const [registerMode, setRegisterMode] =
    useState(false);

  const [registerUsername, setRegisterUsername] =
    useState("");

  const [registerPassword, setRegisterPassword] =
    useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  // ===================================================
  // GENERAL
  // ===================================================

  const [activeTab, setActiveTab] =
    useState("parking");

  const [loading, setLoading] =
    useState(false);

  const [error, setError] =
    useState("");

  const [infoMessage, setInfoMessage] =
    useState("");

  // ===================================================
  // PARKING
  // ===================================================

  const [slots, setSlots] =
    useState([]);

  const [newSlotNumber, setNewSlotNumber] =
    useState("");

  const [newSlotLocation, setNewSlotLocation] =
    useState("");

  const [deletingSlotId, setDeletingSlotId] =
    useState(null);

  // ===================================================
  // BOOKING
  // ===================================================

  const [bookingSlot, setBookingSlot] =
    useState(null);

  const [bookings, setBookings] =
    useState([]);

  const [myBookings, setMyBookings] = useState([]);

  // ===================================================
  // BILLING
  // ===================================================

  // ADMIN bills
  const [bills, setBills] =
    useState([]);

  // USER bills
  const [myBills, setMyBills] =
    useState([]);

  // ===================================================
  // COMMON API REQUEST
  // ===================================================

  const apiRequest = async (
    endpoint,
    options = {}
  ) => {
    const currentToken =
      localStorage.getItem("token");

    const headers = {
      ...(options.body
        ? {
            "Content-Type":
              "application/json",
          }
        : {}),
      ...(options.headers || {}),
    };

    if (currentToken) {
      headers.Authorization =
        `Bearer ${currentToken}`;
    }

    const response = await fetch(
      `${API_BASE}${endpoint}`,
      {
        ...options,
        headers,
      }
    );

    if (response.status === 401) {
      handleLogout();
      throw new Error(
        "Session expired"
      );
    }

    return response;
  };

  // ===================================================
  // LOGIN
  // ===================================================

  const handleLogin = async (e) => {
    e.preventDefault();

    setError("");
    setInfoMessage("");

    try {
      const trimmedUsername = loginUsername.trim();
      const response = await fetch(
        `${API_BASE}/auth/login`,
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            username: trimmedUsername,
            password: loginPassword,
            captchaId: mathCaptcha?.captchaId,
            captchaAnswer: captchaInput,
          }),
        }
      );

      const data = (await response.text()).trim();
      await loadMathCaptcha();

      if (!response.ok) {
        let message = "Invalid username or password.";
        try {
          const parsed = JSON.parse(data);
          message = parsed.message || parsed.error || message;
        } catch {
          if (data && data.trim()) message = data;
        }
        setError(message);
        return;
      }

      const payload = decodeJwt(data);
      const resolvedUsername = payload.sub || trimmedUsername;
      const userRole =
        getRoleFromToken(data);

      localStorage.setItem(
        "token",
        data
      );

      localStorage.setItem(
        "username",
        resolvedUsername
      );

      localStorage.setItem(
        "role",
        userRole
      );

      setToken(data);
      setUsername(resolvedUsername);
      setRole(userRole);

      setLoginPassword("");
      setActiveTab("parking");
    } catch (error) {
      console.error(
        "Login error:",
        error
      );

      setError(
        "Cannot connect to API Gateway. Make sure it is running on port 8080."
      );
    }
  };

  // ===================================================
  // REGISTER
  // ===================================================

  const handleRegister = async (e) => {
    e.preventDefault();
    if (authSubmitting) return;
    setError("");
    setInfoMessage("");
    if (captchaInput.trim() !== mathCaptcha.answer) {
      setError("Incorrect CAPTCHA. Please solve the math question.");
      setCaptchaInput("");
      setMathCaptcha(createMathCaptcha());
      return;
    }
    setAuthSubmitting(true);
    try {
      const response = await fetch(API_BASE + "/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: registerUsername.trim(),
          password: registerPassword,
          captchaId: mathCaptcha?.captchaId,
          captchaAnswer: captchaInput
        })
      });
      const data = await parseResponseJson(response);
      await loadMathCaptcha();
      if (!response.ok) {
        setError(data.message || data.error || ("Registration failed (HTTP " + response.status + ")."));
        return;
      }
      setInfoMessage(data.message || "Account created successfully. You can now log in.");
      setLoginUsername(registerUsername.trim());
      setRegisterUsername("");
      setRegisterPassword("");
      setRegisterMode(false);
    } catch (err) {
      console.error("Registration request failed:", err);
      setError("Cannot connect to API Gateway. Make sure the gateway and Auth Service are running.");
    } finally {
      setAuthSubmitting(false);
    }
  };

  // ===================================================

  // PARKING - GET ALL
  // ===================================================

  const loadParkingSlots = async (
    jwtToken
  ) => {
    setLoading(true);
    setError("");

    try {
      const response =
        await apiRequest(
          "/parking/slots",
          {
            method: "GET",
            headers: {
              Authorization:
                `Bearer ${jwtToken}`,
            },
          }
        );

      if (!response.ok) {
        throw new Error(
          `Parking API returned ${response.status}`
        );
      }

      const data =
        await response.json();

      setSlots(data);
    } catch (error) {
      console.error(
        "Parking error:",
        error
      );

      if (
        error.message !==
        "Session expired"
      ) {
        setError(
          "Unable to load parking slots."
        );
      }
    } finally {
      setLoading(false);
    }
  };

  // ===================================================
  // BOOKING - CREATE
  // ===================================================

  const handleBooking = async (
    slotId
  ) => {
    if (role !== "USER") {
      setError("Only user accounts can book parking slots.");
      return;
    }
    setBookingSlot(slotId);
    setError("");

    try {
      const response =
        await apiRequest(
          "/bookings",
          {
            method: "POST",
            body: JSON.stringify({
              username,
              parkingSlotId: slotId,
              bookingDate:
                getLocalDate(),
            }),
          }
        );

      const data =
        await parseResponseJson(response);

      if (!response.ok) {
        alert(
          "Booking failed: " +
            (data.message ||
              "Unable to create booking")
        );
        return;
      }

      alert(
        "Booking successful!\n\n" +
        `Booking ID: ${data.id}\n` +
        `Parking Slot: ${data.parkingSlotId}\n` +
        `Status: ${data.status}`
      );

      await loadParkingSlots(token);
      await loadMyBookings();

      setActiveTab("bookings");
    } catch (error) {
      console.error(
        "Booking error:",
        error
      );

      if (
        error.message !==
        "Session expired"
      ) {
        alert(
          "Cannot connect to Booking Service."
        );
      }
    } finally {
      setBookingSlot(null);
    }
  };

  // ===================================================
  // ADMIN - LOAD BOOKINGS + BILLS
  // ===================================================

  const loadAdminData = async (
    jwtToken
  ) => {
    try {
      // Bookings
      const bookingResponse =
        await apiRequest(
          "/bookings",
          {
            method: "GET",
            headers: {
              Authorization:
                `Bearer ${jwtToken}`,
            },
          }
        );

      if (bookingResponse.ok) {
        const bookingData =
          await bookingResponse.json();

        setBookings(
          bookingData
        );
      }

      // Bills
      const billResponse =
        await apiRequest(
          "/billing",
          {
            method: "GET",
            headers: {
              Authorization:
                `Bearer ${jwtToken}`,
            },
          }
        );

      if (billResponse.ok) {
        const billData =
          await billResponse.json();

        setBills(billData);
      }
    } catch (error) {
      console.error(
        "Admin data error:",
        error
      );
    }
  };

  // ===================================================
  // ADMIN - ADD PARKING SLOT
  // ===================================================

  const handleAddSlot = async (
    e
  ) => {
    e.preventDefault();

    if (
      !newSlotNumber.trim() ||
      !newSlotLocation.trim()
    ) {
      setError(
        "Slot number and location are required."
      );
      return;
    }

    setError("");

    try {
      const response =
        await apiRequest(
          "/parking/slots",
          {
            method: "POST",
            body: JSON.stringify({
              slotNumber:
                newSlotNumber.trim(),
              location:
                newSlotLocation.trim(),
              available: true,
            }),
          }
        );

      const data =
        await parseResponseJson(response);

      if (!response.ok) {
        setError(
          data.message ||
            "Unable to add parking slot."
        );
        return;
      }

      alert(
        `Parking slot ${data.slotNumber} added successfully.`
      );

      setNewSlotNumber("");
      setNewSlotLocation("");

      await loadParkingSlots(
        token
      );
    } catch (error) {
      console.error(
        "Add slot error:",
        error
      );

      if (
        error.message !==
        "Session expired"
      ) {
        setError(
          "Unable to add parking slot."
        );
      }
    }
  };

  // ===================================================
  // ADMIN - REMOVE PARKING SLOT
  // ===================================================

  const handleDeleteSlot = async (slot) => {
    if (!slot.available) {
      setError("This parking slot is assigned. Release or complete its booking before removing it.");
      return;
    }

    const confirmed = window.confirm(
      `Remove parking slot ${slot.slotNumber} from the database? This action cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingSlotId(slot.id);
    setError("");

    try {
      const response = await apiRequest(
        `/parking/slots/${slot.id}`,
        { method: "DELETE" }
      );

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(
          data?.message ||
          (response.status === 409
            ? "This slot is assigned to an active booking. Release the booking first."
            : `Unable to remove parking slot (HTTP ${response.status}).`)
        );
      }

      // DELETE returns HTTP 204; remove the row from the current UI immediately.
      setSlots((currentSlots) =>
        currentSlots.filter((currentSlot) => currentSlot.id !== slot.id)
      );
      alert(`Parking slot ${slot.slotNumber} was removed successfully.`);
    } catch (error) {
      if (error.message !== "Session expired") {
        setError(error.message || "Unable to remove parking slot.");
      }
    } finally {
      setDeletingSlotId(null);
    }
  };

  // ===================================================
  // USER - LOAD MY BOOKINGS AND BOOKING LIFECYCLE
  // ===================================================

  const loadMyBookings = async () => {
    try {
      const response = await apiRequest("/bookings/my", { method: "GET" });
      if (!response.ok) {
        const data = await parseResponseJson(response);
        throw new Error(data.message || "Unable to load bookings");
      }
      setMyBookings(await response.json());
    } catch (error) {
      if (error.message !== "Session expired") {
        setError(error.message || "Unable to load your bookings.");
      }
    }
  };

  const updateBookingLifecycle = async (bookingId, action) => {
    setError("");
    try {
      const response = await apiRequest(`/bookings/${bookingId}/${action}`, { method: "POST" });
      const data = await parseResponseJson(response);
      if (!response.ok) throw new Error(data.message || `Unable to ${action}`);
      alert(action === "check-in" ? "Check-in successful!" : "Checkout successful. Parking slot is now available.");
      await loadMyBookings();
      await loadParkingSlots(token);
      if (action === "check-out") await loadMyBills();
      if (role === "ADMIN") await loadAdminData(token);
    } catch (error) {
      if (error.message !== "Session expired") {
        setError(error.message || `Unable to ${action}.`);
      }
    }
  };

  const adminReleaseBooking = async (bookingId) => {
    if (!window.confirm(`Release the parking slot for booking #${bookingId}?`)) return;
    setError("");
    try {
      const response = await apiRequest(`/bookings/${bookingId}/admin-release`, { method: "POST" });
      const data = await parseResponseJson(response);
      if (!response.ok) throw new Error(data.message || "Unable to release slot");
      alert("Booking closed and parking slot released.");
      await loadAdminData(token);
      await loadParkingSlots(token);
    } catch (error) {
      if (error.message !== "Session expired") {
        setError(error.message || "Unable to release parking slot.");
      }
    }
  };

  const adminMarkBillPaid = async (billId) => {
    setError("");
    try {
      const response = await apiRequest(`/billing/${billId}/payment-status`, {
        method: "PATCH",
        body: JSON.stringify({ paymentStatus: "PAID" }),
      });
      const data = await parseResponseJson(response);
      if (!response.ok) throw new Error(data.message || "Unable to update payment status");
      await loadAdminData(token);
    } catch (error) {
      if (error.message !== "Session expired") {
        setError(error.message || "Unable to update payment status.");
      }
    }
  };

  // ===================================================
  // USER - LOAD MY BILLS
  // ===================================================

  const loadMyBills = async () => {
    setError("");

    try {
      const response =
        await apiRequest(
          "/billing/my",
          {
            method: "GET",
          }
        );

      if (!response.ok) {
        const data =
          await response.json()
            .catch(() => null);

        throw new Error(
          data?.message ||
            `Billing API returned ${response.status}`
        );
      }

      const data =
        await response.json();

      setMyBills(data);
    } catch (error) {
      console.error(
        "My bills error:",
        error
      );

      if (
        error.message !==
        "Session expired"
      ) {
        setError(
          error.message ||
            "Unable to load your bills."
        );
      }
    }
  };

  // ===================================================
  // LOGOUT
  // ===================================================

  const handleLogout = () => {
    localStorage.removeItem(
      "token"
    );

    localStorage.removeItem(
      "username"
    );

    localStorage.removeItem(
      "role"
    );

    setToken(null);
    setRole("USER");
    setUsername("");

    setSlots([]);
    setBookings([]);
    setMyBookings([]);
    setBills([]);
    setMyBills([]);

    setLoginUsername("");
    setLoginPassword("");

    setActiveTab("parking");
    setError("");
    setInfoMessage("");
  };

  // ===================================================
  // INITIAL LOAD
  // ===================================================

  useEffect(() => {
    if (token) {
      loadParkingSlots(token);

      if (role === "ADMIN") {
        loadAdminData(token);
      } else {
        loadMyBookings();
        loadMyBills();
      }
    }
  }, [token, role]);

  // ===================================================
  // LOGIN / REGISTER PAGE
  // ===================================================

  if (!token) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <div className="logo">P</div>
          <h1>ParkGrid</h1>
          <p className="subtitle">Smart Urban Parking System</p>

          {!registerMode ? (
            <>
              <div className="auth-heading">
                <h2>Welcome Back</h2>
                <p>Login to manage your parking</p>
              </div>
              <form onSubmit={handleLogin}>
                <label>Username</label>
                <input type="text" placeholder="Enter username" value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)} autoComplete="username" required />
                <label>Password</label>
                <input type="password" placeholder="Enter password" value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)} autoComplete="current-password" required />
                <label>Math CAPTCHA: {mathCaptcha?.question || "Loading..."} = ?</label>
                <div className="captcha-input-row">
                  <input type="number" inputMode="numeric" placeholder="Enter answer" value={captchaInput}
                    onChange={(e) => setCaptchaInput(e.target.value)} required />
                  <button type="button" className="secondary-btn" onClick={() => {
                    loadMathCaptcha();
                  }}>New question</button>
                </div>

                <button className="primary-btn" type="submit">Login</button>
              </form>
              {infoMessage && <div className="info-box">{infoMessage}</div>}
              {error && <div className="error-box">{error}</div>}
              <p className="auth-switch">New user?
                <button type="button" className="link-btn" onClick={() => {
                  setRegisterMode(true); setError(""); setInfoMessage("");
                }}>Register here</button>
              </p>
            </>
          ) : (
            <>
              <div className="auth-heading">
                <h2>Create Account</h2>
                <p>Register as a parking user</p>
              </div>
              <form onSubmit={handleRegister}>
                <label>Username</label>
                <input type="text" placeholder="Choose username" value={registerUsername}
                  onChange={(e) => setRegisterUsername(e.target.value)} minLength={3} maxLength={40}
                  autoComplete="username" required />
                <label>Password</label>
                <input type="password" placeholder="Choose password (minimum 8 characters)" value={registerPassword}
                  onChange={(e) => setRegisterPassword(e.target.value)} minLength={8}
                  autoComplete="new-password" required />
                <label>Math CAPTCHA: {mathCaptcha.question} = ?</label>
                <div className="captcha-input-row">
                  <input type="number" inputMode="numeric" placeholder="Enter answer" value={captchaInput}
                    onChange={(e) => setCaptchaInput(e.target.value)} required />
                  <button type="button" className="secondary-btn" onClick={() => {
                    setMathCaptcha(createMathCaptcha()); setCaptchaInput("");
                  }}>New question</button>
                </div>

                <button className="primary-btn" type="submit" disabled={authSubmitting}>
                  {authSubmitting ? "Creating account..." : "Create Account"}
                </button>
              </form>
              {infoMessage && <div className="info-box">{infoMessage}</div>}
              {error && <div className="error-box">{error}</div>}
              <p className="auth-switch">Already have an account?
                <button type="button" className="link-btn" onClick={() => {
                  setRegisterMode(false); setError(""); setInfoMessage("");
                }}>Login</button>
              </p>
            </>
          )}
          <div className="auth-footer">
            <span>JWT Authentication</span><span>•</span><span>Microservices</span>
          </div>
        </div>
      </div>
    );
  }

  // ===================================================
  // DASHBOARD DATA
  // ===================================================

  const availableSlots =
    slots.filter(
      (slot) => slot.available
    ).length;

  const occupiedSlots =
    slots.filter(
      (slot) => !slot.available
    ).length;

  // ===================================================
  // DASHBOARD
  // ===================================================

  return (
    <div className="app-layout">

      {/* SIDEBAR */}

      <aside className="sidebar">

        <div className="sidebar-brand">

          <div className="sidebar-logo">
            P
          </div>

          <div>
            <h1>
              ParkGrid
            </h1>

            <p>
              Smart Parking
            </p>
          </div>

        </div>

        <div className="user-card">

          <div className="user-avatar">
            {username
              ? username
                  .charAt(0)
                  .toUpperCase()
              : "U"}
          </div>

          <div>
            <strong>
              {username}
            </strong>

            <span
              className={
                role === "ADMIN"
                  ? "admin-badge"
                  : "user-badge"
              }
            >
              {role}
            </span>
          </div>

        </div>

        <nav className="nav-menu">

          <button
            className={
              activeTab === "parking"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => {
              setActiveTab(
                "parking"
              );

              loadParkingSlots(
                token
              );
            }}
          >
            <span>
              🅿️
            </span>

            Parking
          </button>

          <button
            className={
              activeTab === "bookings"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => {
              setActiveTab(
                "bookings"
              );

              if (role === "ADMIN") {
                loadAdminData(token);
              } else {
                loadMyBookings();
              }
            }}
          >
            <span>
              📅
            </span>

            Bookings
          </button>

          <button
            className={
              activeTab === "billing"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => {
              setActiveTab(
                "billing"
              );

              if (
                role === "ADMIN"
              ) {
                loadAdminData(
                  token
                );
              } else {
                loadMyBills();
              }
            }}
          >
            <span>
              💳
            </span>

            Billing
          </button>

        </nav>

        <div className="sidebar-bottom">

          <div className="architecture-mini">

            <strong>
              System
            </strong>

            <span>
              API Gateway : 8080
            </span>

            <span>
              Eureka : 8761
            </span>

            <span>
              PostgreSQL
            </span>

          </div>

          <button
            className="logout-sidebar"
            onClick={
              handleLogout
            }
          >
            🚪 Logout
          </button>

        </div>

      </aside>

      {/* MAIN */}

      <main className="main-content">

        <header className="top-header">

          <div>
            <h2>
              {activeTab ===
                "parking" &&
                "Parking Dashboard"}

              {activeTab ===
                "bookings" &&
                "Booking Management"}

              {activeTab ===
                "billing" &&
                "Billing Management"}
            </h2>

            <p>
              Manage your smart parking system
            </p>
          </div>

          <div className="header-status">
            <span className="online-dot"></span>
            System Online
          </div>

        </header>

        {error && (
          <div className="error-box">
            {error}
          </div>
        )}

        {/* =================================================
            PARKING
            ================================================= */}

        {activeTab ===
          "parking" && (
          <section>

            <div className="summary">

              <div className="summary-card">

                <div className="summary-icon">
                  🅿️
                </div>

                <div>
                  <span>
                    Total Slots
                  </span>

                  <strong>
                    {slots.length}
                  </strong>
                </div>

              </div>

              <div className="summary-card available-summary">

                <div className="summary-icon">
                  ✅
                </div>

                <div>
                  <span>
                    Available
                  </span>

                  <strong>
                    {availableSlots}
                  </strong>
                </div>

              </div>

              <div className="summary-card occupied-summary">

                <div className="summary-icon">
                  🚗
                </div>

                <div>
                  <span>
                    Occupied
                  </span>

                  <strong>
                    {occupiedSlots}
                  </strong>
                </div>

              </div>

            </div>

            {/* ADMIN ADD SLOT */}

            {role === "ADMIN" && (
              <div className="panel">

                <div className="panel-title">

                  <div>
                    <h3>
                      Add Parking Slot
                    </h3>

                    <p>
                      Create a new available parking slot
                    </p>
                  </div>

                </div>

                <form
                  className="inline-form"
                  onSubmit={
                    handleAddSlot
                  }
                >

                  <input
                    type="text"
                    placeholder="Slot number e.g. D1"
                    value={
                      newSlotNumber
                    }
                    onChange={(e) =>
                      setNewSlotNumber(
                        e.target.value
                      )
                    }
                    required
                  />

                  <input
                    type="text"
                    placeholder="Location e.g. Third Floor"
                    value={
                      newSlotLocation
                    }
                    onChange={(e) =>
                      setNewSlotLocation(
                        e.target.value
                      )
                    }
                    required
                  />

                  <button
                    className="primary-btn compact-btn"
                    type="submit"
                  >
                    + Add Slot
                  </button>

                </form>

              </div>
            )}

            <div className="section-header">

              <div>
                <h3>
                  Parking Slots
                </h3>

                <p>
                  View current slot availability
                </p>
              </div>

              <button
                className="secondary-btn"
                onClick={() =>
                  loadParkingSlots(
                    token
                  )
                }
              >
                ↻ Refresh
              </button>

            </div>

            {loading && (
              <div className="loading">
                Loading parking slots...
              </div>
            )}

            <div className="slot-grid">

              {slots.map(
                (slot) => (
                  <div
                    className={
                      slot.available
                        ? "slot-card available"
                        : "slot-card occupied"
                    }
                    key={slot.id}
                  >

                    <div className="slot-top">

                      <div className="slot-number">
                        {
                          slot.slotNumber
                        }
                      </div>

                      <span
                        className={
                          slot.available
                            ? "status status-available"
                            : "status status-occupied"
                        }
                      >
                        {slot.available
                          ? "AVAILABLE"
                          : "OCCUPIED"}
                      </span>

                    </div>

                    <div className="slot-location">
                      📍{" "}
                      {
                        slot.location
                      }
                    </div>

                    {role === "USER" && (slot.available ? (
                      <button
                        className="book-btn"
                        onClick={() => handleBooking(slot.id)}
                        disabled={bookingSlot === slot.id}
                      >
                        {bookingSlot === slot.id ? "Booking..." : "Book Slot"}
                      </button>
                    ) : role === "USER" ? (
                      <div className="occupied-text">
                        Currently unavailable
                      </div>
                    ) : null)}

                    {role === "ADMIN" && (
                      <button
                        type="button"
                        className="secondary-btn small-btn"
                        onClick={() => handleDeleteSlot(slot)}
                        disabled={!slot.available || deletingSlotId === slot.id}
                        title={!slot.available ? "Release or complete the active booking before removing this slot" : "Permanently remove this slot"}
                      >
                        {deletingSlotId === slot.id ? "Removing..." : "Remove Slot"}
                      </button>
                    )}

                  </div>
                )
              )}

            </div>

            {!loading &&
              slots.length === 0 && (
                <div className="empty-state">
                  No parking slots found.
                </div>
              )}

          </section>
        )}

        {/* =================================================
            BOOKINGS
            ================================================= */}

        {activeTab ===
          "bookings" && (
          <section>

            {role === "USER" && (
              <>
                <div className="panel">
                  <div className="section-header">
                    <div>
                      <h3>My Bookings</h3>
                      <p>Check in when you arrive and check out when you leave</p>
                    </div>
                    <button className="secondary-btn" onClick={loadMyBookings}>↻ Refresh</button>
                  </div>
                  {myBookings.length === 0 ? (
                    <div className="empty-panel">
                      <div className="large-icon">📅</div>
                      <h3>No bookings found</h3>
                      <p>Book an available parking slot to get started.</p>
                      <button className="primary-btn small-btn" onClick={() => setActiveTab("parking")}>View Parking</button>
                    </div>
                  ) : (
                    <div className="table-wrapper">
                      <table>
                        <thead><tr><th>Booking</th><th>Slot</th><th>Date</th><th>Status</th><th>Check-in</th><th>Check-out</th><th>Action</th></tr></thead>
                        <tbody>
                          {myBookings.map((booking) => (
                            <tr key={booking.id}>
                              <td>#{booking.id}</td>
                              <td>Slot {booking.parkingSlotId}</td>
                              <td>{booking.bookingDate}</td>
                              <td><span className="table-status">{booking.status}</span></td>
                              <td>{booking.checkInTime ? new Date(booking.checkInTime).toLocaleString() : "—"}</td>
                              <td>{booking.checkOutTime ? new Date(booking.checkOutTime).toLocaleString() : "—"}</td>
                              <td>
                                {booking.status === "BOOKED" && <button className="primary-btn small-btn" onClick={() => updateBookingLifecycle(booking.id, "check-in")}>Check In</button>}
                                {booking.status === "ACTIVE" && <button className="primary-btn small-btn" onClick={() => updateBookingLifecycle(booking.id, "check-out")}>Check Out</button>}
                                {(booking.status === "COMPLETED" || booking.status === "CANCELLED") && <span>Closed</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}

            {role === "ADMIN" && (
              <div className="panel">

                <div className="section-header">

                  <div>
                    <h3>
                      All Bookings
                    </h3>

                    <p>
                      Booking Service records
                    </p>
                  </div>

                  <button
                    className="secondary-btn"
                    onClick={() =>
                      loadAdminData(
                        token
                      )
                    }
                  >
                    ↻ Refresh
                  </button>

                </div>

                <div className="table-wrapper">

                  <table>

                    <thead>
                      <tr>
                        <th>
                          ID
                        </th>

                        <th>
                          Username
                        </th>

                        <th>
                          Slot
                        </th>

                        <th>
                          Date
                        </th>

                        <th>Status</th>
                        <th>Times</th>
                        <th>Admin Action</th>
                      </tr>
                    </thead>

                    <tbody>

                      {bookings.map(
                        (booking) => (
                          <tr
                            key={
                              booking.id
                            }
                          >

                            <td>
                              #{booking.id}
                            </td>

                            <td>
                              {
                                booking.username
                              }
                            </td>

                            <td>
                              Slot{" "}
                              {
                                booking.parkingSlotId
                              }
                            </td>

                            <td>
                              {
                                booking.bookingDate
                              }
                            </td>

                            <td>
                              <span className="table-status">
                                {
                                  booking.status
                                }
                              </span>
                            </td>
                            <td>
                              In: {booking.checkInTime ? new Date(booking.checkInTime).toLocaleString() : "—"}
                              <br />
                              Out: {booking.checkOutTime ? new Date(booking.checkOutTime).toLocaleString() : "—"}
                            </td>
                            <td>
                              {(booking.status === "BOOKED" || booking.status === "ACTIVE") &&
                                <button className="secondary-btn" onClick={() => adminReleaseBooking(booking.id)}>Release Slot</button>}
                            </td>

                          </tr>
                        )
                      )}

                    </tbody>

                  </table>

                  {bookings.length === 0 && (
                    <div className="empty-state">
                      No bookings found.
                    </div>
                  )}

                </div>

              </div>
            )}

          </section>
        )}

        {/* =================================================
            BILLING
            ================================================= */}

        {activeTab ===
          "billing" && (
          <section>

            {/* ADMIN */}

            {role === "ADMIN" && (
              <>
                <div className="panel">
                  <div className="panel-title">
                    <div>
                      <h3>Parking Fee Rules</h3>
                      <p>Up to 60 minutes is free. If total parking exceeds 60 minutes, ₹100/hour is charged for the full stay, prorated by the minute.</p>
                    </div>
                  </div>
                  <div className="bill-details">
                    <div><span>Up to 60 minutes</span><strong>FREE</strong></div>
                    <div><span>Over 60 minutes</span><strong>₹100/hour for the full stay</strong></div>
                    <div><span>1 hour 15 minutes</span><strong>₹125</strong></div>
                    <div><span>1.5 hours</span><strong>₹150</strong></div>
                    <div><span>2 hours</span><strong>₹200</strong></div>
                  </div>
                </div>

                {/* ALL BILLS */}

                <div className="panel">

                  <div className="section-header">

                    <div>
                      <h3>
                        All Bills
                      </h3>

                      <p>
                        Billing Service records
                      </p>
                    </div>

                    <button
                      className="secondary-btn"
                      onClick={() =>
                        loadAdminData(
                          token
                        )
                      }
                    >
                      ↻ Refresh
                    </button>

                  </div>

                  <div className="table-wrapper">

                    <table>

                      <thead>
                        <tr>
                          <th>
                            Bill ID
                          </th>

                          <th>
                            Booking
                          </th>

                          <th>
                            Username
                          </th>

                          <th>
                            Amount
                          </th>

                          <th>
                            Payment
                          </th>

                          <th>
                            Action
                          </th>
                        </tr>
                      </thead>

                      <tbody>

                        {bills.map(
                          (bill) => (
                            <tr
                              key={
                                bill.id
                              }
                            >

                              <td>
                                #{
                                  bill.id
                                }
                              </td>

                              <td>
                                #{
                                  bill.bookingId
                                }
                              </td>

                              <td>
                                {
                                  bill.username
                                }
                              </td>

                              <td>
                                ₹{Number(bill.amount ?? 0).toFixed(2)}
                              </td>

                              <td>
                                <span
                                  className={
                                    bill.paymentStatus === "PAID"
                                      ? "table-status"
                                      : "pending-status"
                                  }
                                >
                                  {
                                    bill.paymentStatus
                                  }
                                </span>
                              </td>

                              <td>
                                {bill.paymentStatus === "PENDING" && (
                                  <button
                                    type="button"
                                    className="secondary-btn"
                                    onClick={() => adminMarkBillPaid(bill.id)}
                                  >
                                    Mark Paid
                                  </button>
                                )}
                              </td>

                            </tr>
                          )
                        )}

                      </tbody>

                    </table>

                    {bills.length === 0 && (
                      <div className="empty-state">
                        No bills found.
                      </div>
                    )}

                  </div>

                </div>
              </>
            )}

            {/* USER */}

            {role === "USER" && (
              <div className="panel">

                <div className="section-header">

                  <div>
                    <h3>
                      My Bills
                    </h3>

                    <p>
                      Your final parking fee is calculated automatically at checkout
                    </p>
                  </div>

                  <button
                    className="secondary-btn"
                    onClick={
                      loadMyBills
                    }
                  >
                    ↻ Refresh
                  </button>

                </div>

                <div className="bill-details">
                  <div><span>Up to 60 minutes</span><strong>FREE</strong></div>
                  <div><span>Over 60 minutes</span><strong>₹100/hour for the full stay</strong></div>
                  <div><span>1 hour 15 minutes</span><strong>₹125</strong></div>
                  <div><span>1.5 hours</span><strong>₹150</strong></div>
                  <div><span>2 hours</span><strong>₹200</strong></div>
                </div>

                {myBills.length === 0 ? (
                  <div className="empty-panel">

                    <div className="large-icon">
                      💳
                    </div>

                    <h3>
                      No bills available
                    </h3>

                    <p>
                      Your billing information will appear here after a bill is created.
                    </p>

                    <button
                      className="primary-btn small-btn"
                      onClick={() =>
                        loadMyBills()
                      }
                    >
                      Check Again
                    </button>

                  </div>
                ) : (
                  <div className="my-bills-grid">

                    {myBills.map(
                      (bill) => (
                        <div
                          className="bill-card"
                          key={bill.id}
                        >

                          <div className="bill-header">

                            <div>
                              <span>
                                Bill ID
                              </span>

                              <h3>
                                #{bill.id}
                              </h3>
                            </div>

                            <div className="bill-amount">
                              ₹{Number(bill.amount ?? 0).toFixed(2)}
                            </div>

                          </div>

                          <div className="bill-details">

                            <div>
                              <span>
                                Booking ID
                              </span>

                              <strong>
                                #
                                {
                                  bill.bookingId
                                }
                              </strong>
                            </div>

                            <div>
                              <span>
                                Username
                              </span>

                              <strong>
                                {
                                  bill.username
                                }
                              </strong>
                            </div>

                            <div>
                              <span>
                                Payment Status
                              </span>

                              <strong
                                className={
                                  bill.paymentStatus === "PAID"
                                    ? "table-status"
                                    : "pending-text"
                                }
                              >
                                {
                                  bill.paymentStatus
                                }
                              </strong>
                            </div>

                          </div>

                        </div>
                      )
                    )}

                  </div>
                )}

              </div>
            )}

          </section>
        )}

      </main>
    </div>
  );
}

export default App;