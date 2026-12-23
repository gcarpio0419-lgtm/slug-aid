require("dotenv").config({ path: `../../.env` });
import { initializeApp } from "firebase/app";
import {
	addDoc,
	collection,
	doc,
	DocumentData,
	getDoc,
	getDocs,
	getFirestore,
	onSnapshot,
	setDoc,
	deleteDoc,
} from "firebase/firestore";
import { getDownloadURL, getStorage, listAll, ref } from "firebase/storage";
import { Request, Response, NextFunction, raw } from "express";
import * as admin from "firebase-admin";
import createSlackRouter from "./routes/slack";

// Initialize Firebase Admin SDK
const serviceAccountJson = Buffer.from(
	process.env.FIREBASE_SERVICE_ACCOUNT_KEY ?? "",
	"base64",
).toString("utf-8");

if (serviceAccountJson) {
	const serviceAccount = JSON.parse(serviceAccountJson);
	admin.initializeApp({
		credential: admin.credential.cert(serviceAccount),
	});
} else {
	console.warn("FIREBASE_SERVICE_ACCOUNT_KEY not set — auth middleware will reject all requests");
}

const adminDb = admin.firestore();
function inventoryMetadataRef(location: string) {
	return adminDb.collection("inventoryMetadata").doc(location);
}

function inventoryTimestamp() {
	return {
		updatedAt: admin.firestore.FieldValue.serverTimestamp(),
	};
}

// Parse allowed emails from env
const allowedEmailsByLocation: Record<string, string[]> = {
	"redwood-free-market": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_REDWOOD ?? "[]");
		} catch {
			return [];
		}
	})(),
	"cowell-coffee-shop": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_COWELL ?? "[]");
		} catch {
			return [];
		}
	})(),
	"produce-pop-up": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_PRODUCE ?? "[]");
		} catch {
			return [];
		}
	})(),
	"womxns-center-food-pantry": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_WOMXNS ?? "[]");
		} catch {
			return [];
		}
	})(),
	"center-for-agroecology-farmstand": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_AGROECOLOGY ?? "[]");
		} catch {
			return [];
		}
	})(),
	"lionel-cantu-queer-center-food-pantry": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_QUEER ?? "[]");
		} catch {
			return [];
		}
	})(),
	"ethnic-resource-centers-snack-pantry": (() => {
		try {
			return JSON.parse(
				process.env.ALLOWED_EMAILS_ETHNIC_RESOURCE_CENTERS ?? "[]",
			);
		} catch {
			return [];
		}
	})(),
	"terry-freitas-commons": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_TERRY_FREITAS ?? "[]");
		} catch {
			return [];
		}
	})(),
	"the-cove": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_THE_COVE ?? "[]");
		} catch {
			return [];
		}
	})(),
	"shop": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_SHOP ?? "[]");
		} catch {
			return [];
		}
	})(),
	"merrill-pantry": (() => {
		try {
			return JSON.parse(process.env.ALLOWED_EMAILS_MERRILL ?? "[]");
		} catch {
			return [];
		}
	})(),
};

const express = require("express");

const cors = require("cors");

const app = express();

const firebaseConfig = {
	apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
	authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
	projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
	storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
	messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
	appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
	measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

const locations = [
	"the-cove",
	"womxns-center-food-pantry",
	"redwood-free-market",
	"cowell-coffee-shop",
	"produce-pop-up",
	"terry-freitas-commons",
	"center-for-agroecology-farmstand",
	"ethnic-resource-centers-snack-pantry",
	"lionel-cantu-queer-center-food-pantry",
	"shop",
	"merrill-pantry",
];

const fireApp = initializeApp(firebaseConfig);
const storage = getStorage(fireApp);
const db = getFirestore(fireApp);

const VALID_CATEGORIES = new Set<FoodCategory>([
	"produce",
	"non-perishables",
	"refrigerated",
	"frozen",
	"bakery",
	"other",
])

// Provides runtime validation for the three inventory statuses accepted from API requests
const VALID_AVAILABILITY = new Set<Availability>([
	"in_stock",
	"running_out",
	"out_of_stock",
]);

app.use(
	cors({
		origin: [process.env.NEXT_PUBLIC_WEBSITE_URL, "http://localhost:3000"],
		methods: ["GET", "POST", "PUT", "PATCH", "DELETE"], //added PATCH so it can change an existing item's availability
		credentials: true,
	}),
);

app.use("/slack", createSlackRouter(adminDb, allowedEmailsByLocation));
// Parse JSON request bodies
app.use(express.json());

async function visitorAuthMiddleware(req: Request, res: Response, next: NextFunction) {
	const authHeader = req.headers.authorization;
	if (!authHeader || !authHeader.startsWith("Bearer ")) {
		res.status(401).json({ error: "Missing or invalid Authorization header" });
		return;
	}
	const token = authHeader.slice(7).trim();
	if (!token) {
		res.status(401).json({ error: "Missing authentication token." });
		return;
	}

	try {
		const decoded = await admin.auth().verifyIdToken(token);
		res.locals.firebaseUid = decoded.uid;
		next();
	} catch (error) {
		console.error("Auth error:", error);
		res.status(401).json({ error: "Invalid or expired token" });
		return;
	}
}

// Auth middleware — verifies Firebase ID token and checks facility and email allowlist
async function authMiddleware(req: Request, res: Response, next: NextFunction) {
	const authHeader = req.headers.authorization;
	if (!authHeader || !authHeader.startsWith("Bearer ")) {
		res.status(401).json({ error: "Missing or invalid Authorization header" });
		return;
	}
	

	const token = authHeader.split("Bearer ")[1];
	try {
		const decoded = await admin.auth().verifyIdToken(token);
		const email = decoded.email?.toLowerCase();
		const location = req.params.parameter || req.params.location;
		if (!location || !locations.includes(location)) {
			res.status(400).json({ error: `Invalid location: ${location}` });
			return;
		}

		const allowedEmails = allowedEmailsByLocation[location] ?? [];
		if (!email || !allowedEmails.includes(email)) {
			res.status(403).json({ error: "Forbidden access for facility"});
			return;
		}
		next();
	} catch (error) {
		console.error("Auth error:", error);
		res.status(401).json({ error: "Invalid or expired token" });
		return;
	}
}



// Location validation middleware — checks that the location param is valid
function validateLocation(req: Request, res: Response, next: NextFunction) {
	const location = req.params.parameter || req.params.location;
	if (!location || !locations.includes(location)) {
		res.status(400).json({ error: `Invalid location: ${location}` });
		return;
	}
	next();
}

//retricts availabilty to 3 statuses by the application
type Availability = "in_stock" | "running_out" | "out_of_stock";

type FoodCategory = "produce" | "non-perishables" | "refrigerated" | "frozen" | "bakery" | "other";

//describes firestore food record with its doc ID, labels, and availability
interface FoodItem {
	id:string;
	labels: string[];
	availability: Availability;
	category: FoodCategory;
}
let food: Record<string,FoodItem[]> = {};
let images: { [key: string]: string[] } = {};
let status: { [key: string]: { message: string; timestamp: string } } = {};

//uploads food labels to firebase
async function uploadLabels(
	location: string,
	labels: string[],
	availability: Availability = "in_stock"
): Promise<boolean> {
	const cleanedLabels = labels
		.map((label) => label.trim().replace(/\s+/g, " "))
		.filter(Boolean);

	if (cleanedLabels.length === 0) {
		return false;
	}

	const nameKey = normalizeFoodName(cleanedLabels.join(", "));
	const inventoryRef = adminDb.collection(location);
	const lockRef = adminDb
		.collection("_inventoryImportLocks")
		.doc(location);

	return adminDb.runTransaction(async (transaction) => {
		await transaction.get(lockRef);
		const inventory = await transaction.get(inventoryRef);

		const duplicate = inventory.docs.some((document) => {
			const existingLabels: unknown = document.data().labels;

			if (
				!Array.isArray(existingLabels) ||
				!existingLabels.every(
					(label: unknown) => typeof label === "string"
				)
			) {
				throw new Error("Existing inventory has invalid labels.");
			}

			return (
				normalizeFoodName(existingLabels.join(", ")) === nameKey
			);
		});

		if (duplicate) {
			return false;
		}

		transaction.create(inventoryRef.doc(), {
			labels: cleanedLabels,
			availability,
		});

		transaction.set(lockRef, inventoryTimestamp());

		transaction.set(
			inventoryMetadataRef(location),
			inventoryTimestamp(),
			{ merge: true }
		);

		return true;
	});
}

//fetches the image list (urls) of any given location from firebase
async function fetchImages(location: string) {
	const folderRef = ref(storage, location);
	const result = await listAll(folderRef);
	const urlPromises = result.items.map((itemRef) => getDownloadURL(itemRef));

	// Wait for all download URLs to resolve
	const urls = await Promise.all(urlPromises);
	return urls;
}

//fetches the food list with ids for a given location from firebase
async function fetchFoodWithIds(location: string): Promise<FoodItem[]> {
	const foodArr: FoodItem[] = []
	const querySnapshot = await adminDb.collection(location).get();
	
	querySnapshot.forEach((foodDoc) => {
		const data = foodDoc.data();

		foodArr.push({
			id: foodDoc.id,
			labels: Array.isArray(data.labels) ? data.labels : [],
			availability: data.availability ?? "in_stock",
			category: data.category ?? "other",
		});
	});
	return foodArr;
}

//fetches the status of any given location from firebase
async function fetchStatus(location: string) {
	let result = { message: "", timestamp: "" };
	const queryDoc = await getDoc(doc(db, "status", location));

	if (queryDoc.exists()) {
		result.message = queryDoc.data().status ?? "";
		result.timestamp = queryDoc.data().timestamp ?? "";
	}
	return result;
}

//Updates the status cache on updated values
const statusChanged = onSnapshot(collection(db, "status"), async () => {
	const promises = locations.map(async (locationName) => {
		status[locationName] = await fetchStatus(locationName); // await the promise here
	});

	// Wait for all promises to resolve
	await Promise.all(promises);
});

//Updates the food cache on updated values
locations.forEach((location) => {
	const locationSnapshot = onSnapshot(collection(db, location), async () => {
		food[location] = await fetchFoodWithIds(location);
	});
});


app.get("/staff/want-more/:location", authMiddleware, async(req: Request, res: Response) => {
	const location = req.params.location;
	try {
		const inventorySnapshot = await adminDb.collection(location).get();
		const items: { foodId: string, requestCount: number, labels: string[]}[] = [];
		for (const foodDocument of inventorySnapshot.docs) {
			const requestsReference = foodDocument.ref.collection("wantMore");
			const countSnapshot = await requestsReference.count().get(); // asks firestore to count the req docs without downloading each one
			const requestCount = countSnapshot.data().count;
			const rawLabels: unknown = foodDocument.data().labels;
			const labels = Array.isArray(rawLabels)
				? rawLabels.filter(
					(label): label is string =>
						typeof label === "string" && label.trim().length > 0,
				)
			: [];

			items.push({
				foodId: foodDocument.id,
				labels,
				requestCount,
			});
		}

		res.status(200).json({ items });

	} catch (error) {
		console.error("Failed to load want-more analytics:", error);
		res.status(500).json("Could not load request analytics");
	}
})

//gives a list of urls to the pictures for any given location
app.get("/images/:parameter", async (req: Request, res: Response) => {
	const location = req.params.parameter;

	if (location in images) {
		res.json({ urls: images[location] });
		return;
	}

	try {
		const data = await fetchImages(location);
		images[location] = data;
		res.json({ urls: data });
	} catch (error) {
		console.error("Failed to load facility images:", error);
		res.status(500).json({ error: "Failed to load facility images."});
	}

});

//gives a list of the food curently available at any given location
app.get(
	"/food/:parameter",
	validateLocation,
	async (req: Request, res: Response) => {
		try {
			const location = req.params.parameter;

			const result = await adminDb.runTransaction(
				async (transaction) => {
					const inventory = await transaction.get(
						adminDb.collection(location)
					);

					const metadata = await transaction.get(
						inventoryMetadataRef(location)
					);

					const updatedAt = metadata.data()?.updatedAt;

					return {
						food: inventory.docs.map((document) => {
							const data = document.data();

							return {
								id: document.id,
								labels: Array.isArray(data.labels)
									? data.labels
									: [],
								availability: data.availability ?? "in_stock",
								category: data.category ?? "other",
							};
						}),
						lastUpdated:
							updatedAt instanceof admin.firestore.Timestamp
								? updatedAt.toDate().toISOString()
								: null,
					};
				}
			);

			res.setHeader("Cache-Control", "no-store");
			return res.json(result);
		} catch (error) {
			console.error("Error loading inventory:", error);

			return res.status(500).json({
				error: "Failed to load inventory.",
			});
		}
	}
);

//gives a list of the food with ids for a given location
app.get("/food-ids/:parameter", async (req: Request, res: Response) => {
	const location = req.params.parameter;
	const data = await fetchFoodWithIds(location);
	res.json({ food: data });
});

//gets the current status of any given location
app.get("/status/:parameter", async (req: Request, res: Response) => {
	const location = req.params.parameter;
	if (location in status) {
		res.json({ status: status[location] });
		return;
	}

	const data = await fetchStatus(location);

	status[location] = data;
	res.json({ status: data });
});

app.get("/debug-routes", async (req: Request, res: Response) => {
	res.status(200).json({ ok: true });
});

//gets a formatted list of all the available foods (used for the search bar)
app.get("/all-food", async (req: Request, res: Response) => {
	console.log(Object.keys(food).length === 0);

	if (Object.keys(food).length === 0) {
		// Fetch all locations in parallel and wait for them to complete
		await Promise.all(
			locations.map(async (location) => {
				food[location] = await fetchFoodWithIds(location);
			}),
		);
	}

	// Transform the food data into the expected response format
	const transformedFoodList = Object.entries(food).flatMap(([location, items]) =>
		items.filter(Boolean).map((item) => ({
			location,
			name: item,
		})),
	);

	res.json(transformedFoodList);
});

//want-more authentication
app.get("/want-more/:location", visitorAuthMiddleware, async (req: Request, res: Response) => {
	const location = req.params.location;
	const firebaseUid = res.locals.firebaseUid;

		if (typeof firebaseUid !== "string" || !firebaseUid.trim()) {
		res.status(401).json({
			error: "Missing or invalid",
		});
		return;
	}

	if (!locations.includes(location)) {
		res.status(400).json({
			error: "Invalid location.",
		});
		return;
	}

	try {
		const inventorySnapshot = await adminDb.collection(location).get();
		const foodIds: string[] = [];
		for (const foodDocument of inventorySnapshot.docs) {
			//check visitor's request for food.
			const requestReference = foodDocument.ref.collection("wantMore").doc(firebaseUid);
			const requestSnapshot = await requestReference.get();

			if (requestSnapshot.exists) {
				foodIds.push(foodDocument.id);
			}

		}

		res.setHeader("Cache-Control", "no-store");
		res.status(200).json({ foodIds });
	} catch (error){
		console.log(error);
		res.status(500).json({
			error: "Could not load your requests."
		});
		return;
	}

});

//scans the pictures for labels and uploads the results to firebase
app.post("/scan-items", authMiddleware, async (req: Request, res: Response) => {
	try {
		const visionKeyJson = Buffer.from(
			process.env.VISION_KEY_JSON ?? "",
			"base64",
		).toString("utf-8");
		const credentials = JSON.parse(visionKeyJson);

		const vision = require("@google-cloud/vision");
		const client = new vision.ImageAnnotatorClient({
			credentials,
		});

		const { url, location } = req.body;
		if (!url || !location || !locations.includes(location)) {
			res.status(400).json({ error: "Missing or invalid url/location" });
			return;
		}
		// Use await inside the async function
		const [result] = await client.objectLocalization(url);
		const labels = result.localizedObjectAnnotations;
		// Send the response with the detected labels
		await uploadLabels(location, [
			...new Set(labels.map((item: any) => item.name)),
		] as string[]);

		//updates the cache to include the pictures
		images[location] = await fetchImages(location);

		res.json({ data: labels });
	} catch (error) {
		// Handle errors and send appropriate responses
		console.error(error);
		res
			.status(500)
			.json({ error: "An error occurred while processing your request." });
	}
});

function normalizeFoodName(name: string): string {
  return name
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}
//scans a PDF for item descriptions and uploads them to firebase
app.post("/scan-pdf/:parameter", authMiddleware, validateLocation, async (req: Request, res: Response) => {
	try {
		const location = req.params.parameter;
		const { url } = req.body;

		if (!url) {
			res.status(400).json({ error: "Missing url"});
			return;
		}

		// Download the PDF file
		const axios = require("axios");
		const pdfBuffer = (await axios.get(url, { responseType: "arraybuffer" }))
			.data;
		console.log("PDF buffer size:", pdfBuffer.length);

		// Use pdf-parse to extract text content from the PDF
		const pdfParse = require("pdf-parse");
		const pdfData = await pdfParse(pdfBuffer);
		const text = pdfData.text;
		console.log("PDF text length:", text.length);

		// Split text into lines and clean them
		const lines = text
			.split("\n")
			.map((line: string) => line.trim())
			.filter((line: string) => line.length > 0);

		// Extract item descriptions using pattern matching
		const itemDescriptions = extractItemDescriptions(lines);
		console.log("Reading inventory for:", location);
		const inventory = await adminDb.collection(location).get();
		console.log("Inventory loaded:", inventory.size);
		const seenNames = new Set<string>();

		for (const document of inventory.docs) {
			const labels: unknown = document.data().labels;
			if (
			  !Array.isArray(labels) ||
			  !labels.every((label: unknown) => typeof label === "string")
			) {
			  throw new Error("Existing inventory has invalid labels")
			}
			seenNames.add(normalizeFoodName(labels.join(", ")));
		}

		const newItems: string[] = [];
		let skippedCount = 0;

		for (const description of itemDescriptions) {
			const name = description.trim().replace(/\s+/g, " ");
			const key = normalizeFoodName(name);

			if (!key || seenNames.has(key)) {
				skippedCount ++;
				continue;
			}
			seenNames.add(key);
			newItems.push(name);
		}

		return res.json({
			items: newItems,
			skipped: skippedCount,
			message:
				newItems.length > 0
					? `Found ${newItems.length} new food items.`
					: "No new food items found.",
		});
	} catch (error) {
		console.error("Error scanning PDF:", error);
		return res.status(500).json({
			error: "An error occurred while processing the PDF.",
		});
	}
});

app.post("/scan-pdf-confirm/:parameter", authMiddleware, validateLocation, async (req: Request, res: Response) => {
	try {
		const location = req.params.parameter;
		const { items } = req.body;

		if (!Array.isArray(items)) {
			return res.status(400).json({ error: "Items must be an array." });
		}

		const cleanedItems = items
			.map((item: string) => String(item).trim())
			.filter((item: string) => item.length > 0);

		if (cleanedItems.length === 0) {
			return res.status(400).json({ error: "No valid items to upload." });
		}

		const addedItems: string[] = [];

		for (const item of cleanedItems) {
			const added = await uploadLabels(location, [item]);

			if (added) {
				addedItems.push(item);
			}
		}

		food[location] = await fetchFoodWithIds(location);

		return res.status(200).json({
			uploaded: addedItems.length,
			skipped: cleanedItems.length - addedItems.length,
			items: addedItems,
		});
	} catch (error) {
		console.error("Error confirming PDF items:", error);
		return res.status(500).json({ error: "Failed to save approved PDF items." });
	}
});

function extractItemDescriptions(lines: string[]): string[] {
	const descriptions: string[] = [];
	let parts: string[] = [];
	let readingDescription = false;

	const finishItem = () => {
		const description = parts
			.join(" ")
			.trim()
	    	.replace(/\b\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\b.*$/, "")
      		.replace(/^(?:SC|Veg|Bevg|SS)\s+/i, "")
      		.replace(/\s+/g, " ")
      		.trim();
		if (description.length > 2) {
			descriptions.push(description);
		}
		parts = [];
	};

	for (const rawLine of lines) {
		const line = rawLine.trim();
	    if (!line) continue;
	
	    // Handles "340011Chicken..." and "340011 Chicken...".
	    const itemStart = line.match(/^(\d{6})(?=\D|$)\s*(.*)$/);
	    let text: string;
	
	    if (itemStart) {
	      finishItem();
	      readingDescription = true;
	      text = itemStart[2];
	    } else {
	      if (!readingDescription) continue;
	      text = line;
	    }
	
	    // Stop at packaging or quantity columns, including merged
	    // PDF text such as "150LB150.00" and "20/1 Lb40CASE...".
	    const quantityColumn = text.search(
	      /\b\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?(?:\s+\d+(?:\.\d+)?)?\s*(?:CASE|LBS?|EACH)(?=\d|\s|$)/i
	    );
	
	    if (quantityColumn !== -1) {
	      const descriptionPart = text.slice(0, quantityColumn).trim();
	
	      if (descriptionPart) {
	        parts.push(descriptionPart);
	      }
	
	      readingDescription = false;
	    } else {
	      parts.push(text);
	    }
	  }
	
	  finishItem();
	  return descriptions;
}

function cleanDescription(rawDescription: string): string {
	let description = rawDescription;

	// First, remove any leading item numbers (6 digits)
	description = description.replace(/^\d{6}/, "").trim();

	// Remove common prefixes (without requiring space after)
	description = description
		.replace(/^(Veg|SC|Bevg|Bread|Raleys)/i, "") // Remove category prefixes
		.trim();

	// Stop at quantity indicators (numbers followed by units or slashes)
	const stopPatterns = [
		/\d+\/\d+/, // "12/16", "24/1"
		/\d+\s+(oz|lb|lbs|case|each)/i, // "16 oz", "1 lb"
		/\d+\s+\d+/, // "120 0"
		/\b(LB|CASE|EACH)\b/i, // Unit indicators
	];

	for (const pattern of stopPatterns) {
		const match = description.match(pattern);
		if (match) {
			description = description.substring(0, match.index).trim();
			break;
		}
	}

	// Remove trailing numbers and common suffixes
	description = description
		.replace(/\s+\d+$/, "") // Remove trailing numbers
		.replace(/\s+(dry|refrigerated|food)$/i, "") // Remove storage type
		.trim();

	// Normalize spacing and clean up
	description = description.replace(/\s+/g, " ").trim();

	// Handle specific cases where text got concatenated
	if (description.includes("Spagehtti")) {
		description = description.replace("Pasta Spagehtti", "Pasta Spaghetti");
	}

	return description;
}

function extractFoodItemsFallback(lines: string[]): string[] {
	const descriptions: string[] = [];

	// Food-related keywords for fallback detection
	const foodKeywords = [
		"kale",
		"cucumber",
		"peanut butter",
		"beans",
		"pasta",
		"spaghetti",
		"tomato",
		"sauce",
		"tuna",
		"onion",
		"potato",
		"turmeric",
		"lemonade",
		"bread",
		"chili",
		"rice",
		"green beans",
		"mushroom",
		"vegetable",
		"veg",
	];

	// Headers and non-food terms to exclude
	const excludeTerms = [
		"item",
		"description",
		"order",
		"qty",
		"accepted",
		"uom",
		"gross",
		"weight",
		"unit",
		"price",
		"packaging",
		"type",
		"pack",
		"size",
		"handling",
		"requirements",
		"shopping",
		"cart",
		"summary",
		"total",
		"due",
		"line",
		"items",
		"cube",
		"techbridge",
		"copyright",
		"terms",
		"condition",
		"privacy",
		"policy",
		"appointment",
		"reference",
		"number",
		"pickup",
		"delivery",
		"deliver",
		"date",
		"time",
		"comment",
		"agency",
		"express",
		"aws",
		"cloud",
		"https",
		"www",
		"agencyexpress",
	];

	for (const line of lines) {
		// Skip if line contains exclude terms
		if (
			excludeTerms.some((term) => line.toLowerCase().includes(term.toLowerCase()))
		) {
			continue;
		}

		// Skip if line is mostly numbers or currency
		if (/^\d+(\.\d{2})?$/.test(line) || /\$\d+\.\d{2}/.test(line)) {
			continue;
		}

		// Check if line contains food keywords
		if (
			foodKeywords.some((keyword) =>
				line.toLowerCase().includes(keyword.toLowerCase()),
			)
		) {
			const cleaned = cleanDescription(line);
			if (cleaned && cleaned.length > 2) {
				descriptions.push(cleaned);
			}
		}
	}

	return descriptions;
}

app.put("/update-status/:parameter", authMiddleware, validateLocation, async (req: Request, res: Response) => {
	try {
		const { message } = req.body;
		const location = req.params.parameter;
		const timestamp = new Date().toISOString();
		console.log(location);
		await setDoc(doc(db, "status", location), { status: message, timestamp });
		console.log("Document added/updated successfully!");
	} catch (error) {
		console.error("Error adding/updating document:", error);
	}
	res.status(200).json({ success: true });
});

//rejects messy values before writing to Firestore
app.put("/update-food/:parameter", authMiddleware, validateLocation, async (req: Request, res: Response) => {
	try {
		const { 
			message,
			availability = "in_stock", 
			category = "other",
		}: {
			message?: unknown;
			availability?: unknown;
			category?: unknown;
		} = req.body;
		console.log(message);
		const location = req.params.parameter;
		console.log(location);

		if (
			!Array.isArray(message) ||
			message.length === 0 ||
			!message.every(
				(label) =>
					typeof label === "string" &&
					label.trim().length > 0
			)
		) {
			return res.status(400).json({
				error: "At least one valid food label is required.",
			});
		}

		if (
			typeof availability !== "string" ||
			!VALID_AVAILABILITY.has(
				availability as Availability
			)
		) {
			return res.status(400).json({
				error: "Invalid availability value.",
			});
		}

		if (
			typeof category !== "string" ||
			!VALID_CATEGORIES.has(
				category as FoodCategory
			)
		) {
			return res.status(400).json({
				error: "Invalid food category."
			})
		}

		const labels = message.map((label: string) =>
			label.trim().replace(/\s+/g, " ")
		);
		
		const nameKey = normalizeFoodName(labels.join(", "));
		const inventoryRef = adminDb.collection(location);
		
		// Coordinates simultaneous additions for this facility.
		const lockRef = adminDb
			.collection("_inventoryImportLocks")
			.doc(location);
		
		const added = await adminDb.runTransaction(async (transaction) => {
			await transaction.get(lockRef);
			const inventory = await transaction.get(inventoryRef);
		
			const duplicate = inventory.docs.some((document) => {
				const existingLabels: unknown = document.data().labels;
		
				if (
					!Array.isArray(existingLabels) ||
					!existingLabels.every(
						(label: unknown) => typeof label === "string"
					)
				) {
					throw new Error("Existing inventory has invalid labels.");
				}
		
				return (
					normalizeFoodName(existingLabels.join(", ")) === nameKey
				);
			});
		
			if (duplicate) {
				return false;
			}
		
			transaction.set(lockRef, {
				updatedAt: admin.firestore.FieldValue.serverTimestamp(),
			});
		
			transaction.create(inventoryRef.doc(), {
				labels,
				availability,
				category
			});

			transaction.set(
				inventoryMetadataRef(location),
				inventoryTimestamp(),
				{merge: true}
			);
		
			return true;
		});
		
		if (!added) {
			res.status(409).json({
				success: false,
				error: "This food item already exists in this facility.",
			});
			return;
		}
		
		res.status(200).json({ success: true });
		return;
	} catch (error) {
		console.error("Error adding/updating document:", error);
		res.status(500).json({ error: "Failed to update food" });
	}
});

app.put("/want-more/:location/:foodId", visitorAuthMiddleware, async (req: Request, res: Response) => {
	const { location, foodId } = req.params;
	const firebaseUid = res.locals.firebaseUid;

	if (typeof firebaseUid !== "string" || !firebaseUid.trim()) {
		res.status(401).json({
			error: "Missing or invalid",
		});
		return;
	}

	if (!locations.includes(location)) {
		res.status(400).json({
			error: "Invalid location.",
		});
		return;
	}

	try {
		const docReference = adminDb.collection(location).doc(foodId);
		const foodSnapshot = await docReference.get();
		if (!foodSnapshot.exists) {
			res.status(404).json({
				error: "Food item not found.",
			});
			return;
		}
		const requestReference = docReference.collection("wantMore").doc(firebaseUid);
		await requestReference.set({
			requested: true,
		});

		return res.status(200).json({
			wantsMore: true,
		});
	} catch (error) {
		console.error("Failed to save want-more request:", error);

		res.status(500).json({
			error: "Failed to save want-more request:",
		});
		return;
	}
});

//updated only the availability of an existing authenticated food record
app.patch("/food/:location/:id/availability", authMiddleware, validateLocation, async (req: Request, res: Response) => {
	try {
			const { location, id } = req.params;
			const {
				availability,
			}: {
				availability?: unknown;
			} = req.body;

			if (
				typeof availability !== "string" || !VALID_AVAILABILITY.has(availability as Availability
				)
			) {
				return res.status(400).json({
					error: "Invalid availability value.",
				});
			}
		const foodReference = adminDb.collection(location).doc(id);

		const found = await adminDb.runTransaction(async (transaction) => {
			const existingFood = await transaction.get(foodReference);

			if (!existingFood.exists) {
				return false;
			}

			// Saving the same availability isn't an inventory change.
			const currentAvailability =
				existingFood.data()?.availability ?? "in_stock";

			if (currentAvailability === availability) {
				return true;
			}

			transaction.update(foodReference, { availability });

			transaction.set(
				inventoryMetadataRef(location),
				inventoryTimestamp(),
				{ merge: true }
			);

			return true;
		});

		if (!found) {
			return res.status(404).json({
				error: "Food item not found.",
			});
		}

			return res.status(200).json({
				success: true,
				id,
				availability,
			});
		} catch (error) {
			console.error("Error updating food availability:", error);

			return res.status(500).json({
				error: "Failed to update food availability.",
			});
		}
	}
);

app.patch("/food/:location/:id/category", authMiddleware, validateLocation, async (req: Request, res: Response) => {
	try {
			const { location, id } = req.params;
			const {
				category,
			}: {
				category?: unknown;
			} = req.body;

			if (
				typeof category !== "string" || !VALID_CATEGORIES.has(category as FoodCategory
				)
			) {
				return res.status(400).json({
					error: "Invalid food category.",
				});
			}
		const foodReference = adminDb.collection(location).doc(id);

		const found = await adminDb.runTransaction(async (transaction) => {
			const existingFood = await transaction.get(foodReference);

			if (!existingFood.exists) {
				return false;
			}

			// Saving the same category isn't an inventory change.
			const currentCategory =
				existingFood.data()?.category ?? "other";

			if (currentCategory === category) {
				return true;
			}

			transaction.update(foodReference, { category });

			transaction.set(
				inventoryMetadataRef(location),
				inventoryTimestamp(),
				{ merge: true }
			);

			return true;
		});

		if (!found) {
			return res.status(404).json({
				error: "Food item not found.",
			});
		}

			return res.status(200).json({
				success: true,
				id,
				category,
			});
		} catch (error) {
			console.error("Error updating food category:", error);

			return res.status(500).json({
				error: "Failed to update food category.",
			});
		}
	}
);

// remove Vistor id (undo request)
app.delete("/want-more/:location/:foodId", visitorAuthMiddleware, async (req: Request, res: Response) => {
	const { location, foodId } = req.params;

	const firebaseUid = res.locals.firebaseUid;

	if (typeof firebaseUid !== "string" || !firebaseUid.trim()) {
		res.status(401).json({
			error: "UID needs to be non-empty.",
		});
		return;
	}

	if (!locations.includes(location)) {
		res.status(400).json({
			error: "Location is not allowed.",
		});
		return;
	}

	try {
		const requestReference = adminDb.collection(location).doc(foodId).collection("wantMore").doc(firebaseUid);
		await requestReference.delete();
		res.status(200).json({ wantsMore: false });
	} catch (error) {
		res.status(500).json({error: "Could not remove your request."});
		console.error("Failed to remove want more request:", error)
		return;
	}
});

// DELETE a food document by id for a given location
app.delete("/food/:location/:id", authMiddleware, validateLocation, async (req: Request, res: Response) => {
	const { location, id } = req.params;
	try {
		const foodReference = adminDb.collection(location).doc(id);

		await adminDb.runTransaction(async (transaction) => {
			const existingFood = await transaction.get(foodReference);

			// Deleting an already-missing item doesn't advance the timestamp.
			if (!existingFood.exists) {
				return;
			}

			transaction.delete(foodReference);

			transaction.set(
				inventoryMetadataRef(location),
				inventoryTimestamp(),
				{ merge: true }
			);
		});
		res.status(200).json({ success: true });
	} catch (error) {
		console.error("Error deleting food document:", error);
		res.status(500).json({ error: "Failed to delete food documents" });
	}
});

// Ensures propper port usage
const PORT = process.env.EXPRESS_PORT || 3022;
app.listen(PORT, () => {
	console.log(`Server running on port ${PORT}`);
});

module.exports = app;
