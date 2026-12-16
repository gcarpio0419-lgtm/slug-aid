"use client";

import { onAuthStateChanged, signOut, User } from "firebase/auth";
import ImageUploader from "@/components/ImageUploader";
import { useEffect, useState } from "react";
import { auth } from "@/utils/firebase-config";
import LoginScreen from "@/components/LoginScreen";
import DemandSummary from "@/components/DemandSummary";

const allowedEmails: string[] = JSON.parse(
    process.env.NEXT_PUBLIC_ALLOWED_EMAILS_MERRILL ?? "[]"
);

const Home = () => {
    const [user, setUser] = useState<User | null>(null);
    const [authorized, setAuthorized] = useState(false);
    const [loading, setLoading] = useState(true);
    const [activeView, setActiveView] = useState<"inventory" | "demand">("inventory");

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
            setLoading(false);
            if (firebaseUser) {
                const email = firebaseUser.email?.toLowerCase();
                if (email && allowedEmails.includes(email)) {
                    setUser(firebaseUser);
                    setAuthorized(true);
                } else {
                    setUser(null);
                    setAuthorized(false);
                }
            }
        });

        return () => unsubscribe();
    }, []);

    function handleLogout() {
        signOut(auth);
        window.location.reload();
    }


    if (loading) {
        return <p>Loading...</p>;
    }

    return authorized && user ? (
        <div className="bg-white flex justify-center items-center">
            <button type="button" onClick={() => setActiveView("inventory")}>Inventory</button>
            <button type="button" onClick={() => setActiveView("demand")}>Demand Summary</button>
            {activeView === "inventory" ? (
                <ImageUploader signOut={handleLogout} location="merrill-pantry" />
            ) : (
                <DemandSummary
                    user={user}
                    location="merrill-pantry"
                />
            )}
        </div>
    ) : (
        <LoginScreen />
    );

};

export default Home;