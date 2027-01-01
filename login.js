import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";

import {
    getAuth,
    GoogleAuthProvider,
    signInWithPopup,
    signInWithRedirect,
    signInWithCredential,
    signInWithEmailAndPassword,
    setPersistence,
    browserLocalPersistence,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

import {
    getFirestore,
    doc,
    getDoc,
    updateDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-functions.js";


const firebaseConfig = {
    apiKey: "AIzaSyARFZiBsFAtgKAtWtMnyka52PORQFolijI",
    authDomain: "urbannoir-13ce8.firebaseapp.com",
    projectId: "urbannoir-13ce8",
    storageBucket: "urbannoir-13ce8.firebasestorage.app",
    messagingSenderId: "1059246827383",
    appId: "1:1059246827383:web:caa91c40c408d46e3b6372",
    measurementId: "G-CEPWKZXQVF"
};


const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app);
const resolveUsernameLogin = httpsCallable(functions, "resolveUsernameLogin");

const provider = new GoogleAuthProvider();


// Buttons / inputs
const googleLoginBtn = document.getElementById("googleLoginBtn");
const btnText = document.getElementById("btnText");

const idLoginForm = document.getElementById("idLoginForm");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const guestLoginBtn = document.getElementById("guestLoginBtn");
const loginDivider = document.querySelector(".login-divider");
const loginMethodsUnavailable = document.getElementById("loginMethodsUnavailable");

let isProcessing = false;

async function applyConfiguredLoginMethods() {
    try {
        const configSnap = await getDoc(doc(db, "settings", "siteConfig"));
        if (!configSnap.exists()) return;

        const config = configSnap.data();
        const methods = [
            config.enableId !== false,
            config.enableGoogle !== false,
            config.enableGuest !== false
        ];

        idLoginForm.style.display = methods[0] ? "" : "none";
        googleLoginBtn.style.display = methods[1] ? "" : "none";
        guestLoginBtn.style.display = methods[2] ? "" : "none";
        loginDivider.style.display = methods.filter(Boolean).length > 1 ? "" : "none";
        loginMethodsUnavailable.hidden = methods.some(Boolean);
    } catch (error) {
        console.error("Could not load configured login methods:", error);
    }
}

applyConfiguredLoginMethods();


// -----------------------------------------
// Username lookup keeps existing Firebase email/password credentials intact.
// -----------------------------------------

function makeLoginEmail(versityId) {
    return `${versityId}@hiddentunnel.local`;
}


// -----------------------------------------
// Route user
// -----------------------------------------

async function checkAndRouteUser(user) {

    isProcessing = true;

    localStorage.setItem("ug_current_user_id", user.uid);

    try {

        const snap = await getDoc(
            doc(db, "users", user.uid)
        );

        if (snap.exists()) {

            window.location.replace("index.html");

        } else {

            window.location.replace("createaccount.html");

        }

    } catch (err) {

        console.error("User verification error:", err);

        isProcessing = false;

        resetGoogleButton();
    }
}


// -----------------------------------------
// Google button reset
// -----------------------------------------

function resetGoogleButton() {

    googleLoginBtn.disabled = false;

    googleLoginBtn.classList.remove("loading");

    btnText.textContent = "Continue with Google";
}

window.addEventListener("native-google-auth", async (event) => {
    const { idToken, error } = event.detail || {};
    if (error || !idToken) {
        isProcessing = false;
        resetGoogleButton();
        alert(error || "Google sign-in did not return a valid credential.");
        return;
    }

    try {
        const credential = GoogleAuthProvider.credential(idToken);
        const result = await signInWithCredential(auth, credential);
        await checkAndRouteUser(result.user);
    } catch (authError) {
        console.error("Native Google sign-in failed:", authError);
        isProcessing = false;
        resetGoogleButton();
        alert("Authentication failed: " + authError.message);
    }
});


// -----------------------------------------
// Existing Firebase session
// -----------------------------------------

onAuthStateChanged(auth, (user) => {

    if (user && !isProcessing) {

        googleLoginBtn.disabled = true;

        googleLoginBtn.classList.add("loading");

        btnText.textContent = "Recognizing user...";

        checkAndRouteUser(user);
    }

});


// -----------------------------------------
// USERNAME + PASSWORD LOGIN
// -----------------------------------------

idLoginForm.addEventListener("submit", async (e) => {

    e.preventDefault();

    if (isProcessing) return;

    const username = usernameInput.value.trim();
    const normalizedUsername = username.toLocaleLowerCase();
    const password = passwordInput.value;

    if (!username || username.length > 50) {
        alert("Enter your username (up to 50 characters).");
        return;
    }

    if (password.length < 6) {
        alert("Password must be at least 6 characters.");
        return;
    }


    isProcessing = true;

    const loginButton =
        idLoginForm.querySelector("button");

    loginButton.disabled = true;

    loginButton.textContent = "AUTHENTICATING...";


    try {

        await setPersistence(
            auth,
            browserLocalPersistence
        );


        const loginDetails = await resolveUsernameLogin({ username, usernameLower: normalizedUsername });
        const loginEmail = loginDetails.data.loginEmail;
        if (!loginEmail) {
            throw new Error("This account is not configured for username and password sign-in. Try Google sign-in or contact support.");
        }

        const result = await signInWithEmailAndPassword(
            auth,
            loginEmail,
            password
        );

        const profileSnap = await getDoc(doc(db, "users", result.user.uid));
        const profile = profileSnap.exists() ? profileSnap.data() : {};
        if ((profile.fullName === username && !profile.username) || (profile.username && !profile.usernameLower)) {
            const canonicalUsername = profile.username || username;
            try {
                await updateDoc(doc(db, "users", result.user.uid), {
                    username: canonicalUsername,
                    usernameLower: canonicalUsername.toLocaleLowerCase()
                });
            } catch (error) {
                console.error("Could not save the legacy username:", error);
            }
        }


        localStorage.setItem(
            "ug_current_user_id",
            result.user.uid
        );


        loginButton.textContent =
            "ACCESS GRANTED";


        await checkAndRouteUser(result.user);


    } catch (error) {

        console.error(
            "Username Login Error:",
            error
        );


        isProcessing = false;

        loginButton.disabled = false;

        loginButton.textContent =
            "LOGIN WITH USERNAME";


        if (
            error.code === "auth/invalid-credential" ||
            error.code === "auth/user-not-found" ||
            error.code === "auth/wrong-password" ||
            error.code === "functions/not-found"
        ) {

            alert(
                "Invalid username or password."
            );

        } else {

            alert(
                "Login failed: " +
                error.message
            );
        }
    }

});


// -----------------------------------------
// GOOGLE LOGIN
// -----------------------------------------

googleLoginBtn.addEventListener(
    "click",
    async () => {

        if (isProcessing) return;


        googleLoginBtn.disabled = true;

        googleLoginBtn.classList.add("loading");

        btnText.textContent = "Connecting...";


        try {

            await setPersistence(
                auth,
                browserLocalPersistence
            );

            if (window.NativeAuth?.signInWithGoogle) {
                isProcessing = true;
                window.NativeAuth.signInWithGoogle();
                return;
            }

            const result =
                await signInWithPopup(
                    auth,
                    provider
                );


            btnText.textContent =
                "Accessing terminal...";


            await checkAndRouteUser(
                result.user
            );


        } catch (error) {

            console.error(
                "Popup Login Failed:",
                error
            );

            if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/web-storage-unsupported"].includes(error.code)) {
                try {
                    await signInWithRedirect(auth, provider);
                    return;
                } catch (redirectError) {
                    console.error("Google redirect sign-in failed:", redirectError);
                    error = redirectError;
                }
            }

            resetGoogleButton();
            isProcessing = false;


            if (
                error.code !==
                "auth/popup-closed-by-user"
            ) {

                alert(
                    "Authentication failed: " +
                    error.message
                );
            }
        }

    }
);
