import { getVisitorUser } from "./visitor-auth";

export async function saveWantMore(locationId: string, foodId: string) {
    const user = await getVisitorUser();
    const token = await user.getIdToken();
    const url = `${process.env.NEXT_PUBLIC_API_URL}/want-more/${encodeURIComponent(locationId)}/${encodeURIComponent(foodId)}`;
    const response = await fetch(url, {
        method: "PUT",
        headers: {
            Authorization: `Bearer ${token}`,
        },
    });

    if (!response.ok) {
        throw new Error("Could not save your request. Please try again.");
    }
}

export async function removeWantMore(locationId: string, foodId: string) {
    const user = await getVisitorUser();
    const token = await user.getIdToken();
    const url = `${process.env.NEXT_PUBLIC_API_URL}/want-more/${encodeURIComponent(locationId)}/${encodeURIComponent(foodId)}`;
    const response = await fetch(url, {
        method: "DELETE",
        headers: {
            Authorization: `Bearer ${token}`,
        },
    });

    if (!response.ok) {
        throw new Error("Could not remove your request. Please try again.");
    }
}

export async function loadWantMoreIds(locationId: string): Promise<string[]> {
    const user = await getVisitorUser();
    const token = await user.getIdToken();
    const url = `${process.env.NEXT_PUBLIC_API_URL}/want-more/${encodeURIComponent(locationId)}`;
    const response = await fetch(url, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${token}`,
        },
    });

    if (!response.ok) {
        throw new Error("Could not load your request. Please try again.");
    }

    const data = await response.json();
    if (data == null || !Array.isArray(data.foodIds) || !data.foodIds.every((id: unknown) => typeof id === "string")) {
        //.every() checks whether every item in an array passes a test
        throw new Error("Invalid response while loading your requests.");
    }
    return data.foodIds;
}