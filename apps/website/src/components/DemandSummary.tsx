import { onAuthStateChanged, signOut, User } from "firebase/auth";
import ImageUploader from "@/components/ImageUploader";
import { useEffect, useState } from "react";

export default function DemandSummary({
    user,
    location,
}: {
    user: User;
    location: string;
}) {
    const [items, setItems] = useState< { foodId: string, labels: string[], requestCount: number }[]>([]);
    const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
    useEffect(() => {
        async function loadDemandCount(staffUser: User) {
            try {
                const token = await staffUser.getIdToken();
                const response = await fetch(
                `${process.env.NEXT_PUBLIC_API_URL}/staff/want-more/${encodeURIComponent(location)}`,
                    {
                        headers: { Authorization: `Bearer ${token}` },
                    },
                );
                
                if (!response.ok) {
                    throw new Error(`Error: ${response.statusText}`);
                }

                const data = await response.json();
                setItems(data.items);
                setStatus("success");
            } catch( error ) {
            
            setStatus("error");
            console.error("Error fetching data", error)
        
        }
    }

    setStatus("loading");
    loadDemandCount(user);
    }, [user,location]);

    if (status === "loading") {
        return <p role="status">Loading demand counts...</p>
    }

    if (status === "error") {
        return <p role="alert">Could not load demand counts.</p>;
    }

    if (items.length === 0) {
        return <p>No inventory items.</p>;
    }
        
    return (
        <ul>
            {items.map((item) => (
                <li key={item.foodId}>
                {item.labels.join(", ") || `Unnamed Item (${item.foodId})`} — {item.requestCount} requests
                </li>
            ))}
        </ul>
    )
}