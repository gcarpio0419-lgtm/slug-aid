"use client";

import Image from "next/image";
import { useState, ChangeEvent, useEffect } from "react";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage, auth } from "../utils/firebase-config";
import analyzeImage from "@/utils/cloud-vision";
import LocationData from "@/location-data.json";

async function getAuthToken(): Promise<string | undefined> {
	return auth.currentUser?.getIdToken();
}

type Availability = "in_stock" | "running_out" | "out_of_stock";
type AvailabilityFilter = Availability | "all";

type FoodCategory = "produce" | "non-perishables" | "refrigerated" | "frozen" | "bakery" | "other";
const foodCategories: { value: FoodCategory, label: string}[] = [
	{ value: "produce", label: "Produce"},
	{ value: "non-perishables", label: "Non-Perishables"},
	{ value: "refrigerated", label: "Refrigerated"},
	{ value: "frozen", label: "Frozen"},
	{ value: "bakery", label: "Bakery"},
	{ value: "other", label: "Other"},
];

import {
	Box,
	Button,
	CircularProgress,
	FormControl,
	InputLabel,
	MenuItem,
	Select,
	TextField,
	Snackbar,
	Alert,
} from "@mui/material";
import { stringify } from "querystring";
import { Category } from "@mui/icons-material";

async function updateStatus({
	message,
	location,
}: {
	message: string;
	location: string;
}) {
	try {
		const token = await getAuthToken();
		const response = await fetch(
			`${process.env.NEXT_PUBLIC_API_URL}/update-status/${location}`,
			{
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					...(token && { Authorization: `Bearer ${token}` }),
				},
				body: JSON.stringify({ message }),
			}
		);

		if (!response.ok) {
			throw new Error(`Error: ${response.statusText}`);
		}

		const data = await response.json();
		return data;
	} catch (error) {
		console.error("Error fetching data:", error);
	}
}

async function updateFood({
	message,
	location,
	availability,
	category,
}: {
	message: string[];
	location: string;
	availability: Availability;
	category: FoodCategory;
}) {
	const token = await getAuthToken();

	const response = await fetch(
		`${process.env.NEXT_PUBLIC_API_URL}/update-food/${encodeURIComponent(location)}`,
		{
			method: "PUT",
			headers: {
				"Content-Type": "application/json",
				...(token && { Authorization: `Bearer ${token}` }),
			},
			body: JSON.stringify({ message, availability, category }),
		}
	);

	const data = await response.json();

	if (!response.ok) {
		throw Object.assign(
			new Error(data.error || "Failed to update food."),
			{ status: response.status }
		);
	}

	return data;
}

interface ImageUploaderProps {
	signOut: () => void;
	location: string;
}

type FoodEntryFormProps = {
	onSubmitFood: (text: string) => Promise<string>;
	isSubmitting: boolean;
	foodCategory: FoodCategory;
	onCategoryChange: (value: FoodCategory) => void;
	foodAvailability: Availability;
	onAvailabilityChange: (value: Availability) => void;
}

function FoodEntryForm({
	onSubmitFood,
	isSubmitting,
	foodCategory,
	onCategoryChange,
	foodAvailability,
	onAvailabilityChange,
}: FoodEntryFormProps) {
	const [foodText, setFoodText] = useState<string>("");

	const handleSubmit = async() => {
		const remainingText = await onSubmitFood(foodText);
		setFoodText(remainingText);
	}
	return (
		<>
			<TextField
				label="Update Food (comma separated)"
				fullWidth
				value={foodText}
				onChange={(e) => setFoodText(e.target.value)}
				margin="normal"
				variant="outlined"
				disabled={isSubmitting}
			/>
			<FormControl fullWidth margin="normal" disabled={isSubmitting}>
				<InputLabel id="food-category-label">
					Food Category
				</InputLabel>

				<Select
					labelId="food-category-label"
					value={foodCategory}
					label="Food Category"
					onChange={(event) =>
						onCategoryChange(
							event.target.value as FoodCategory
						)
					}
				>
					<MenuItem value="produce">
						PRODUCE
					</MenuItem>

					<MenuItem value="non-perishables">
						NON-PERISHABLES
					</MenuItem>

					<MenuItem value="refrigerated">
						REFRIGERATED
					</MenuItem>

					<MenuItem value="frozen">
						FROZEN
					</MenuItem>

					<MenuItem value="bakery">
						BAKERY
					</MenuItem>

					<MenuItem value="other">
						OTHER
					</MenuItem>
				</Select>
			</FormControl>

			<FormControl fullWidth margin="normal" disabled={isSubmitting}>
				<InputLabel id="food-availability-label">
					Availability
				</InputLabel>

				<Select
					labelId="food-availability-label"
					value={foodAvailability}
					label="Availability"
					onChange={(event) =>
						onAvailabilityChange(
							event.target.value as Availability
						)
					}
				>
					<MenuItem value="in_stock">
						IN STOCK
					</MenuItem>

					<MenuItem value="running_out">
						RUNNING OUT
					</MenuItem>

					<MenuItem value="out_of_stock">
						OUT OF STOCK
					</MenuItem>
				</Select>
			</FormControl>

			<Button
				variant="contained"
				color="success"
				onClick={handleSubmit}
				fullWidth
				disabled={isSubmitting}
				sx={{ marginTop: 2 }}
			>
				{isSubmitting ? (
					<CircularProgress size={24} color="inherit" />
				) : (
					"Update Food"
				)}
			</Button>
		</>
	);
}

export default function ImageUploader({ 
	signOut, 
	location,
}: ImageUploaderProps) {
	// Specify the type as `File | null`
	const [file, setFile] = useState<File | null>(null);
	const [uploading, setUploading] = useState<boolean>(false);
	const [actionLoading, setActionLoading] = useState<boolean>(false); // New loading state
	const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
	const [statusText, setStatusText] = useState<string>("");
	const [foodAvailability, setFoodAvailability] = useState<Availability>("in_stock");
	const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>("all");
	const [foodCategory, setFoodCategory] = useState<FoodCategory>("other");
	const [isSavingCategory, setIsSavingCategory] = useState<boolean>(false);
	const [searchTerm, setSearchTerm] = useState("");

	// Snackbar state
	const [snackbarOpen, setSnackbarOpen] = useState(false);
	const [snackbarMessage, setSnackbarMessage] = useState("");
	const [snackbarSeverity, setSnackbarSeverity] = useState<"success" | "error" | "warning">(
		"success"
	);

	// Food list state
	const [foodList, setFoodList] = useState<{ id: string; labels: string[]; availability: Availability, category?: FoodCategory }[]>(
		[]
	);
	const filteredFoodList = foodList.filter((item) => {
		const availability = item.availability ?? "in_stock";
		return (
			availabilityFilter === "all" ||
			availability === availabilityFilter
		);
	});

	// matching items (jump-to)
	const query = searchTerm.trim().toLowerCase();
	const suggestions = query 
		? filteredFoodList.filter((item) => 
			item.labels.some((label) => label.toLowerCase().includes(query))) : [];

	const [draggedFoodId, setDraggedFoodId] = useState<string | null>(null);
	const [dragOverCategory, setDragOverCategory] = useState<FoodCategory | null>(null);

	const [foodLoading, setFoodLoading] = useState<boolean>(false);
	const [selectedFoodIds, setSelectedFoodIds] = useState<string[]>([]);

	// Add PDF upload state
	const [pdfFile, setPdfFile] = useState<File | null>(null);
	const [pdfUploading, setPdfUploading] = useState<boolean>(false);
	const [pdfUploadedUrl, setPdfUploadedUrl] = useState<string | null>(null);

	// misc.
	const [pdfPreviewItems, setPdfPreviewItems] = useState<
		{ id: string; name: string; selected: boolean}[]
	>([]);
	const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);

	// Fetch food list for the selected location (with ids)
	const fetchFoodList = async (loc = location) => {
		setFoodLoading(true);
		try {
			const response = await fetch(
				`${process.env.NEXT_PUBLIC_API_URL}/food-ids/${loc}`, {cache: "no-store"}
			);
			if (response.ok) {
				const data = await response.json();
				setFoodList(Array.isArray(data.food) ? data.food : []);
				setSelectedFoodIds([]); // Clear selection on refresh
			} else {
				setFoodList([]);
			}
		} catch {
			setFoodList([]);
		} finally {
			setFoodLoading(false);
		}
	};

	// Handle checkbox selection
	const handleSelectFood = (id: string) => {
		setSelectedFoodIds((prev) =>
			prev.includes(id) ? prev.filter((fid) => fid !== id) : [...prev, id]
		);
	};

	// Updates an existing item's availabilty and synchronizes the local list after success
	const handleAvailabilityChange = async (
	id: string,
	availability: Availability
	) => {
		try {
			const token = await getAuthToken();

			const response = await fetch(
				`${process.env.NEXT_PUBLIC_API_URL}/food/${location}/${id}/availability`,
				{
					method: "PATCH",
					headers: {
						"Content-Type": "application/json",
						...(token && {
							Authorization: `Bearer ${token}`,
						}),
					},
					body: JSON.stringify({
						availability,
					}),
				}	
			);

			if (!response.ok) {
				throw new Error(
					`Error updating availability: ${response.statusText}`
				);
			}

			// Replaces only the updated item's availability while preserving the rest of the list.
			setFoodList((currentFoodList) =>
				currentFoodList.map((foodItem) =>
					foodItem.id === id
						? {
								...foodItem,
								availability,
							}
						: foodItem
				)
			);

			setSnackbarMessage("Availability updated successfully.");
			setSnackbarSeverity("success");
			setSnackbarOpen(true);
		} catch (error) {
			console.error("Error updating availability:", error);

			setSnackbarMessage("Failed to update availability.");
			setSnackbarSeverity("error");
			setSnackbarOpen(true);
		}
	};

	const handleCategoryChange = async (
	id: string,
	category: FoodCategory
	) => {
		if (isSavingCategory) {return};
		setIsSavingCategory(true);
		try {
			const token = await getAuthToken();
			const response = await fetch(
				`${process.env.NEXT_PUBLIC_API_URL}/food/${location}/${id}/category`,
				{
					method: "PATCH",
					headers: {
						"Content-Type": "application/json",
						...(token && {
							Authorization: `Bearer ${token}`,
						}),
					},
					body: JSON.stringify({
						category,
					}),
				}	
			);

			if (!response.ok) {
				throw new Error(
					`Error updating category: ${response.statusText}`
				);
			}

			// Replaces only the updated item's category while preserving the rest of the list.
			setFoodList((currentFoodList) =>
				currentFoodList.map((foodItem) =>
					foodItem.id === id
						? {
								...foodItem,
								category,
							}
						: foodItem
				)
			);

			setSnackbarMessage("Category updated successfully.");
			setSnackbarSeverity("success");
			setSnackbarOpen(true);
		} catch (error) {
			console.error("Error updating category:", error);

			setSnackbarMessage("Failed to update category.");
			setSnackbarSeverity("error");
			setSnackbarOpen(true);
		} finally {
			setIsSavingCategory(false);
		}
	};


	// Delete selected food documents
	const handleDeleteSelected = async () => {
		setFoodLoading(true);
		try {
			const token = await getAuthToken();
			await Promise.all(
				selectedFoodIds.map((id) =>
					fetch(`${process.env.NEXT_PUBLIC_API_URL}/food/${location}/${id}`, {
						method: "DELETE",
						headers: {
							...(token && { Authorization: `Bearer ${token}` }),
						},
					})
				)
			);
			await fetchFoodList();
		} catch {
			// Optionally show error
		} finally {
			setFoodLoading(false);
		}
	};

	useEffect(() => {
		fetchFoodList();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [location]);

	const handleSnackbarClose = (
		_event?: React.SyntheticEvent | Event,
		reason?: string
	) => {
		if (reason === "clickaway") {
			return;
		}
		setSnackbarOpen(false);
	};

	const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
		if (event.target.files && event.target.files[0]) {
			const selectedFile = event.target.files[0];
			// Check if file is an image
			if (selectedFile.type.startsWith("image/")) {
				setFile(selectedFile);
			} else {
				setSnackbarMessage("Please select an image file (JPG, PNG, GIF, etc.)");
				setSnackbarSeverity("error");
				setSnackbarOpen(true);
				// Clear the input
				event.target.value = "";
			}
		}
	};

	const handleUpload = async () => {
		if (!file) return;
		if (!location) return;

		setActionLoading(true); // Start loading
		setUploading(true);
		const storageRef = ref(storage, `${location}/${file.name}`);

		try {
			await uploadBytes(storageRef, file);
			const url = await getDownloadURL(storageRef);
			await analyzeImage({ url: url ?? "", location: location ?? "" });
			setUploadedUrl(url);
			setSnackbarMessage("Image uploaded successfully!");
			setSnackbarSeverity("success");
			setSnackbarOpen(true);
			console.log("File Uploaded Successfully");
			// Refresh food list after scan/upload
			await fetchFoodList();
		} catch (error) {
			console.error("Error uploading the file", error);
		} finally {
			setUploading(false);
			setActionLoading(false); // End loading
		}
	};

	// PDF file input handler
	const handlePdfFileChange = (event: ChangeEvent<HTMLInputElement>) => {
		if (event.target.files && event.target.files[0]) {
			const selectedFile = event.target.files[0];
			// Check if file is a PDF
			if (selectedFile.type === "application/pdf") {
				setPdfFile(selectedFile);
			} else {
				setSnackbarMessage("Please select a PDF file");
				setSnackbarSeverity("error");
				setSnackbarOpen(true);
				// Clear the input
				event.target.value = "";
			}
		}
	};

	// PDF scan handler
	const handlePdfScan = async () => {
		if (!pdfFile) return;
		if (!location) return;

		setActionLoading(true);
		setPdfUploading(true);
		try {
			const storageRef = ref(storage, `${location}/pdfs/${pdfFile.name}`);
			await uploadBytes(storageRef, pdfFile);
			const url = await getDownloadURL(storageRef);
			setPdfUploadedUrl(url);
			// Call backend to scan PDF
			const token = await getAuthToken();
			const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/scan-pdf/${location}`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					...(token && { Authorization: `Bearer ${token}` }),
				},
				body: JSON.stringify({ url, location }),
			});
			if (!response.ok) {
				throw new Error(`Error: ${response.statusText}`);
			}
			const data = await response.json();
			const previewItems = (data.items || []).map((name: string, index: number) => ({
				id: `${index}-${name}`,
				name,
				selected: true,
			}));
			setPdfPreviewItems(previewItems);
			setPdfPreviewOpen(true);
			setSnackbarMessage("Review scanned items before saving");
			setSnackbarSeverity("success");
			setSnackbarOpen(true);
			await fetchFoodList(); // Refresh food list after scan
		} catch (error) {
			console.error("Error scanning PDF:", error);
			setSnackbarMessage("Error scanning PDF");
			setSnackbarSeverity("error");
			setSnackbarOpen(true);
		} finally {
			setPdfUploading(false);
			setActionLoading(false);
		}
	};

	// confirm handler
	const handleConfirmPdfItems = async () => {
		const approvedItems = pdfPreviewItems
			.filter((item) => item.selected)
			.map((item) => item.name.trim())
			.filter(Boolean);
		if (approvedItems.length === 0) {
			setSnackbarMessage("No valid items selected.");
			setSnackbarSeverity("error");
			setSnackbarOpen(true);
			return;
		}
		setActionLoading(true);
		try {
			const token = await getAuthToken();
			const response = await fetch(
				`${process.env.NEXT_PUBLIC_API_URL}/scan-pdf-confirm/${location}`,
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						...(token && { Authorization: `Bearer ${token}` }),
					},
					body: JSON.stringify({ items: approvedItems }),
				}
			);
			if (!response.ok) {
				throw new Error(`Error: ${response.statusText}`);
			}
			const data = await response.json();

			setSnackbarMessage(
				data.uploaded 
					? `Added ${data.uploaded} items successfully.`
					: "Items saved successfully."
			);
			setSnackbarSeverity("success");
			setSnackbarOpen(true);
			setPdfPreviewItems([]);
			setPdfPreviewOpen(false);
			await fetchFoodList();

		} catch (error) {
			console.error("Error saving approved PDF items:", error);
			setSnackbarMessage("Error saving approved items.");
		} finally {
			setActionLoading(false);
		}
	};

	//cancel button
	const handleCancelPdfPreview = () => {
		setPdfPreviewItems([]);
		setPdfPreviewOpen(false);
		setPdfFile(null);
		setPdfUploadedUrl(null);
		setSnackbarMessage("PDF Review cancelled.");
		setSnackbarSeverity("success");
		setSnackbarOpen(true);
	}

	const handleSubmitFood = async (text: string) => {
		const foodArray = text
		.split(",")
		.map((f) => f.trim())
		.filter(Boolean);

		if (foodArray.length === 0) {
			setSnackbarMessage("Enter a food item first.");
			setSnackbarSeverity("warning");
			setSnackbarOpen(true);
			return text;
		}
		setActionLoading(true);

		const added: string[] = [];
		const duplicates: string[] = [];
		const failed: string[] = [];
		try {
			for (const foodItem of foodArray) {
				try {
					const result = await updateFood({
						message: [foodItem], // Send as single item array
						location: location,
						availability: foodAvailability,
						category: foodCategory,
					});
					if (result?.success === true) {
						added.push(foodItem);
					} else {
						failed.push(foodItem);
					}
				} catch (error) {
					if (
						error instanceof Error &&
						"status" in error &&
						error.status === 409
					) {
						duplicates.push(foodItem);
					} else {
						console.error(`Error adding ${foodItem}:`, error);
						failed.push(foodItem);
					}
				}
			}

			if(failed.length === 0) {
				setFoodAvailability("in_stock");
			}
			const messages: string[] = [];

			if (added.length > 0) {
				messages.push(`Added: ${added.join(", ")}.`);
			}

			if (duplicates.length > 0) {
				messages.push(`Already listed: ${duplicates.join(", ")}.`);
			}
			if (failed.length > 0) {
				messages.push(`Could not add: ${failed.join(", ")}.`);
			}

			if (added.length > 0 || duplicates.length > 0) {
				try {
					await fetchFoodList();
				} catch (error) {
					console.error("Error refreshing inventory:", error);
					messages.push("Refresh the page to see current inventory.");
				}
			}

			setSnackbarMessage(messages.join(" "));
			setSnackbarSeverity(
				failed.length > 0
					? "error"
						: duplicates.length > 0
							? "warning"
							: "success"
			);
			setSnackbarOpen(true);
			return failed.join(", ");
		} finally {
				setActionLoading(false);
		}
	};

	return (
		<div className="flex flex-col">
			<Box
				sx={{
					display: "flex",
					flexDirection: { xs: "column", md: "row" },
					gap: 4,
					padding: 3,
					maxWidth: 1000,
					margin: "auto",
					background: "white",
				}}
			>

				{/* Uploader Section */}
				<Box sx={{ flex: 1, minWidth: 0 }}>
					{/*
					<FormControl fullWidth margin="normal">
						<InputLabel id="locations-label">Location</InputLabel>
						<Select
							labelId="locations-label"
							value={location}
							onChange={(e) => setLocation(e.target.value)}
							label="Location"
						>
							{Object.entries(LocationData).map(([key, location]) => (
								<MenuItem key={key} value={key}>
									{location.name}
								</MenuItem>
							))}
						</Select>
					</FormControl>
					*/}

					<TextField
						type="file"
						fullWidth
						onChange={handleFileChange}
						margin="normal"
						variant="outlined"
						inputProps={{ accept: "image/*" }}
						InputLabelProps={{ shrink: true }}
					/>

					<Button
						variant="contained"
						fullWidth
						color="primary"
						onClick={handleUpload}
						disabled={uploading || actionLoading}
						sx={{ marginTop: 2 }}
					>
						{actionLoading ? (
							<CircularProgress size={24} color="inherit" />
						) : (
							"Upload Image"
						)}
					</Button>

					{uploadedUrl && (
						<Box sx={{ marginTop: 3, textAlign: "center" }}>
							<p>Uploaded image:</p>
							<Image
								src={uploadedUrl}
								alt="Uploaded image"
								width={300}
								height={300}
								layout="responsive"
							/>
						</Box>
					)}

					<TextField
						label="Update Status"
						fullWidth
						value={statusText}
						onChange={(e) => setStatusText(e.target.value)}
						margin="normal"
						variant="outlined"
					/>

					<Button
						variant="contained"
						color="secondary"
						onClick={async () => {
							setActionLoading(true); // Start loading
							const result = await updateStatus({
								message: statusText,
								location: location,
							});
							if (result) {
								setSnackbarMessage("Status updated successfully!");
								setSnackbarSeverity("success");
								setSnackbarOpen(true);
							}
							setActionLoading(false); // End loading
						}}
						fullWidth
						disabled={actionLoading}
						sx={{ marginTop: 2 }}
					>
						{actionLoading ? (
							<CircularProgress size={24} color="inherit" />
						) : (
							"Update Status"
						)}
					</Button>

					<FoodEntryForm 
						onSubmitFood={handleSubmitFood} 
						isSubmitting={actionLoading}
						foodCategory={foodCategory}
						onCategoryChange={setFoodCategory}
						foodAvailability={foodAvailability}
						onAvailabilityChange={setFoodAvailability}
					/>

					{/* PDF Upload Section */}
					<TextField
						type="file"
						fullWidth
						inputProps={{ accept: ".pdf" }}
						onChange={handlePdfFileChange}
						margin="normal"
						variant="outlined"
						InputLabelProps={{ shrink: true }}
					/>
					<Button
						variant="contained"
						fullWidth
						color="primary"
						onClick={handlePdfScan}
						disabled={pdfUploading || actionLoading || !pdfFile}
						sx={{ marginTop: 2 }}
					>
						{pdfUploading ? (
							<CircularProgress size={24} color="inherit" />
						) : (
							"Scan PDF"
						)}
					</Button>
					{pdfPreviewOpen && (
						<Box sx={{ marginTop: 3 }}>
							<h3>Review scanned items</h3>

							{pdfPreviewItems.length === 0 ? (
								<p>No scanned items to review.</p>
							) : (
								pdfPreviewItems.map((item) => (
									<Box
										key={item.id}
										sx={{
											display: "flex",
											alignItems: "center",
											gap: 1,
											marginBottom: 1,
										}}
									>
										<input
											type="checkbox"
											checked={item.selected}
											onChange={() => {
												setPdfPreviewItems((prev) =>
													prev.map((entry) =>
														entry.id === item.id
															? { ...entry, selected: !entry.selected }
															: entry
													)
												);
											}}
										/>

										<TextField
											fullWidth
											size="small"
											value={item.name}
											onChange={(e) => {
												setPdfPreviewItems((prev) =>
													prev.map((entry) =>
														entry.id === item.id
															? { ...entry, name: e.target.value }
															: entry
													)
												);
											}}
										/>
									</Box>
								))
							)}
							<Box sx={{ display: "flex", gap: 2, marginTop: 2}}>
								<Button	
									variant="outlined"
									fullWidth
									onClick={handleCancelPdfPreview}
									disabled={actionLoading}
								>
									Cancel
								</Button>

								<Button
									variant="contained"
									color="success"
									fullWidth
									sx={{ marginTop: 2 }}
									onClick={handleConfirmPdfItems}
									disabled={actionLoading}
								>
									{actionLoading ? (
										<CircularProgress size={24} color="inherit" />
									) : (
										`Add ${pdfPreviewItems.filter((item) => item.selected).length} Items`
									)}
								</Button>
							</Box>
						</Box>
					)}
					{pdfUploadedUrl && (
						<Box sx={{ marginTop: 2, textAlign: "center" }}>
							<p>
								Uploaded PDF:{" "}
								<a href={pdfUploadedUrl} target="_blank" rel="noopener noreferrer">
									View PDF
								</a>
							</p>
						</Box>
					)}

					<Snackbar
						open={snackbarOpen}
						autoHideDuration={3000}
						onClose={handleSnackbarClose}
						anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
					>
						<Alert
							onClose={handleSnackbarClose}
							severity={snackbarSeverity}
							sx={{ width: "100%" }}
						>
							{snackbarMessage}
						</Alert>
					</Snackbar>
				</Box>

				{/* Food List Sidebar */}
				<Box
					sx={{
						flex: 1,
						minWidth: 0,
						borderLeft: { md: "1px solid #eee" },
						paddingLeft: { md: 3 },
						marginTop: { xs: 4, md: 0 },
					}}
				>
					<h3 style={{ marginTop: 0 }}>Current Food at this Location</h3>
					<Box
						sx={{
							position: "sticky",
							top: 0,
							zIndex: 1,
							bgcolor: "background.paper",
							py: 1,

						}}
					>
						<FormControl fullWidth size="small" sx={{ mb: 2 }}>
							<InputLabel id="availability-filter-label">
								Filter by availability
							</InputLabel>

							<Select
								labelId="availability-filter-label"
								value={availabilityFilter}
								label="Filter by availability"
								onChange={(event) => {
									setAvailabilityFilter(
										event.target.value as AvailabilityFilter
									);

									// Prevent hidden selected items from being deleted accidentally.
									setSelectedFoodIds([]);
								}}
							>
								<MenuItem value="all">All items</MenuItem>
								<MenuItem value="in_stock">In stock</MenuItem>
								<MenuItem value="running_out">Running out</MenuItem>
								<MenuItem value="out_of_stock">Out of stock</MenuItem>
							</Select>
						</FormControl>
						<TextField
							label="Find an item"
							type="search"
							size="small"
							fullWidth
							value={searchTerm}
							onChange={(event) => setSearchTerm(event.target.value)}
						/>

						{suggestions.length > 0 && (
						<ul style={{ maxHeight: "20vh", overflowY: "auto"}}>
							{suggestions.map((item) => (
							<li key={item.id}>
								<a href={`#inventory-${item.id}`}>{item.labels.join(", ")}</a>
							</li>
							))}
						</ul>
						)}
					</Box>
					{foodLoading ? (
						<CircularProgress size={24} />
					) : foodList.length === 0 ? (
						<p>No food items found.</p>
					) : (
						<>
							<div role="status">
								{isSavingCategory && "Saving Category..."}
							</div>
							{foodCategories.map((category) => {
								const categoryItems = filteredFoodList.filter((item) => {
									const itemCategory = item.category ?? "other"
									return itemCategory === category.value;
								})

								return (
									<section 
										key={category.value} 
										onDragOver={(event) => 
											{event.preventDefault()
											
											if (draggedFoodId !== null) {
												setDragOverCategory(category.value);
											}
										}}
										onDrop={ (event) => {
											event.preventDefault();

											if (draggedFoodId === null) {
												return;
											}

											handleCategoryChange(draggedFoodId, category.value);
											setDraggedFoodId(null);
										}}

										onDragLeave={(event) => {
											const nextTarget = event.relatedTarget;

											if (
												!(nextTarget instanceof Node) ||
												!event.currentTarget.contains(nextTarget)
											) {
												setDragOverCategory(null);
											}
										}}

										style={{
											borderBottom: dragOverCategory === category.value
												? "3px solid #2563eb"
												: "3px solid #ddd",
											paddingBottom: 16,
											marginBottom: 16,
											transition: "border-color 150ms ease",
										}}
									>
										<h4>{category.label}</h4>
										<ul style={{ paddingLeft: 20 }}>
											{categoryItems.sort((a, b) =>
												a.labels.join(", ").localeCompare(b.labels.join(", "), "en", {
													sensitivity: "base",
												})
												).map((item) => (
												<li
													key={item.id}
													id={`inventory-${item.id}`}
													style={{ display: "flex", alignItems: "center", marginBottom: 4, scrollMarginTop: "calc(8rem + 20vh)", }}
													draggable
													onDragStart={() => setDraggedFoodId(item.id)}
													onDragEnd={() => setDraggedFoodId(null)}
													className="target:outline target:outline-2 target:outline-slugBlue"
												>
													<input
														type="checkbox"
														checked={selectedFoodIds.includes(item.id)}
														onChange={() => handleSelectFood(item.id)}
														style={{ marginRight: 8 }}
													/>
													<span style={{ flex: 1 }}>
														{item.labels && item.labels.length > 0
															? item.labels.join(", ")
															: "(no label)"}
													</span>

													<Select
														size="small"
														value={item.availability ?? "in_stock"}
														onChange={(event) =>
															handleAvailabilityChange(
																item.id,
																event.target.value as Availability
															)
														}
														sx={{ minWidth: 150 }}
													>
														<MenuItem value="in_stock">
															IN STOCK
														</MenuItem>

														<MenuItem value="running_out">
															RUNNING OUT
														</MenuItem>

														<MenuItem value="out_of_stock">
															OUT OF STOCK
														</MenuItem>
													</Select>

													<Select
														size="small"
														value={item.category ?? "other"}
														onChange={(event) =>
															handleCategoryChange(
																item.id,
																event.target.value as FoodCategory
															)
														}
														sx={{ minWidth: 150 }}
													>
														<MenuItem value="produce">
															PRODUCE
														</MenuItem>

														<MenuItem value="non-perishables">
															NON-PERISHABLES
														</MenuItem>

														<MenuItem value="refrigerated">
															REFRIGERATED
														</MenuItem>

														<MenuItem value="frozen">
															FROZEN
														</MenuItem>

														<MenuItem value="bakery">
															BAKERY
														</MenuItem>

														<MenuItem value="other">
															OTHER
														</MenuItem>
													</Select>
												</li>
											))}
										</ul>
									</section>
								);
							})}
						</>
					)}
					{selectedFoodIds.length > 0 && (
						<Button
							variant="contained"
							color="error"
							onClick={handleDeleteSelected}
							sx={{ mb: 2 }}
						>
							Delete Selected
						</Button>
					)}
				</Box>
			</Box>
			<div style={{ padding: "20px", textAlign: "center" }}>
				<Button
					sx={{
						display: "block",
						margin: "0 auto",
						maxWidth: "200px",
						width: "100%",
					}}
					variant="contained"
					color="error"
					onClick={() => signOut()}
				>
					Sign Out
				</Button>
			</div>
		</div>
	);
}
