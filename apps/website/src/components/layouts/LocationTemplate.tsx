"use client";

import MenuBar from "@/components/MenuBar";
import Image from "next/image";
import { useEffect, useState } from "react";
import Footer from "../Footer";
import { Dialog, DialogContent } from "@mui/material";
import FoodLabel from "../FoodLabel";
import { loadWantMoreIds } from "@/utils/want-more-api";
import { FolderOff } from "@mui/icons-material";

type Availability = "in_stock" | "running_out" | "out_of_stock";
type FoodCategory = "produce" | "non-perishables" | "refrigerated" | "frozen" | "bakery" | "other";
interface FoodItem {
	id: string;
	labels: string[];
	availability: Availability;
	category?: FoodCategory;
}

interface imageData {
	urls: string[];
}

interface FoodData {
	food: FoodItem[];
	lastUpdated?: string | null;
}

interface statusData {
	status: {
		message: string;
		timestamp: string;
	};
}

interface Config {
	config: {
		name: string;
		image: string;
		about: string;
		hours: Record<string, string>;
		dbName: string;
	};
}

const foodCategories: { value: FoodCategory; label: string }[] = [
	{ value: "produce" , label: "Produce"},
	{ value: "non-perishables", label: "Non-Perishables"},
	{ value: "refrigerated" , label: "Refrigerated"},
	{ value: "frozen", label: "Frozen"},
	{ value: "bakery", label: "Bread and Bakery"},
	{ value: "other", label: "Other"},
]

export default function LocationTemplate({ config }: Config) {
	const [foodList, setFoodList] = useState<FoodItem[]>([]);
	const [foodImages, setFoodImages] = useState<string[]>([]);
	const [status, setStatus] = useState<{ message: string; timestamp: string } | null>(null);
	const [inventoryLastUpdated, setInventoryLastUpdated] = useState<string | null>(null);
	const [requestedFoodIds, setRequestedFoodIds] = useState<string[]>([]);
	const [isLoadingRequests, setIsLoadingRequests] = useState(true);
	const [requestsError, setRequestsError] = useState<string | null>(null);
	const [hightlightedFoodId, setHighlightedFoodId] = useState<string | null>(null);

	const handleWantMoreChange = (foodId: string, wantsMore: boolean) => {
		setRequestedFoodIds(previous => {
			if (wantsMore) {
				return previous.includes(foodId) ? previous : [...previous,foodId];
			}
			return previous.filter(id => id !== foodId);
		})
	}

	useEffect(() => {

		let cancelled = false;
		const fetchRequests = async() => {
			setIsLoadingRequests(true);
			setRequestsError(null);
			setRequestedFoodIds([]);

			try {
				const ids = await loadWantMoreIds(config.dbName);
				if (!cancelled) {
					setRequestedFoodIds(ids);
				}
			} catch (error) {
				console.error("Failed to load want-more requests", error);
				if (!cancelled) {
					setRequestsError(error instanceof Error ? error.message : "Could not load the requests");
				}
			} finally {
				if (!cancelled) {
					setIsLoadingRequests(false);
				}
			}
		};
		fetchRequests();
		const cleanUp = () => {
			cancelled = true;
		};

		return cleanUp;

	}, [config.dbName]);

	useEffect(() => {
		const fetchData = async () => {
			try {
				const response = await fetch(
					`${process.env.NEXT_PUBLIC_API_URL}/food/${config.dbName}`
				);
				if (!response.ok) {
					throw new Error(`Error: ${response.statusText}`);
				}
				const data: FoodData = await response.json();

				setFoodList(data.food);
				setInventoryLastUpdated(data.lastUpdated ?? null);
			} catch (error) {
				console.error("Error fetching food:", error);
			}
		};

		const fetchImages = async () => {
			try {
				const response = await fetch(
					`${process.env.NEXT_PUBLIC_API_URL}/images/${config.dbName}`
				);

				if (!response.ok) {
					throw new Error(`Error: ${response.statusText}`);
				}
				const data: imageData = await response.json();

				console.log(data.urls);
				setFoodImages(data.urls ?? []);
			} catch (error) {
				console.error("Error fetching images:", error);
			}
		};

		const fetchStatus = async () => {
			try {
				const response = await fetch(
					`${process.env.NEXT_PUBLIC_API_URL}/status/${config.dbName}`
				);

				if (!response.ok) {
					throw new Error(`Error: ${response.statusText}`);
				}
				const data: statusData = await response.json();

				console.log(data.status);
				setStatus(data.status);
			} catch (error) {
				console.error("Error fetching status:", error);
			}
		};

		const handleVisibilityChange = () =>  {
			if (document.visibilityState === "visible") {
				fetchData();
			}
		};

		document.addEventListener("visibilitychange",handleVisibilityChange);

		fetchImages();
		fetchData();
		fetchStatus();
		return () => {
			document.removeEventListener("visibilitychange",handleVisibilityChange);
		};
	}, 
	[config.dbName]);

	// jump-to logic

	const hasFoodItems = foodList.length > 0;

	useEffect(() => {
		if (!hasFoodItems) return;
		
		function centerSelectedFood() {
			const hash = window.location.hash;
			const foodId = hash.startsWith("#food-") ? hash.slice('#food-'.length) : null;
			setHighlightedFoodId(foodId);

			if (foodId) {
				document.getElementById(`food-${foodId}`) ?.scrollIntoView({ block: "center", inline: "nearest"});
			}
		}

		centerSelectedFood();
		window.addEventListener("hashchange", centerSelectedFood);
		return () => window.removeEventListener("hashchange", centerSelectedFood);
	}, [hasFoodItems]);

	function ImageCard({ src }: { src: string }) {
		const [imageOpen, setImageOpen] = useState(false);

		return (
			<div className="relative aspect-square rounded-xl overflow-hidden my-4 md:w-[41vw] md:h-[20vw] w-full h-[60vw]">
				<Image
					onClick={() => setImageOpen(true)}
					className="w-full h-full object-cover "
					alt="picture"
					fill
					src={src}
				/>
				{/* Dialog Popup */}
				<Dialog
					open={imageOpen}
					onClose={() => setImageOpen(false)}
					className="w-full h-full"
				>
					<DialogContent className="h-[50vh] aspect-[16/9]">
						<div>
							<Image
								className="w-full h-full object-fill"
								alt="picture"
								fill
								src={src}
							/>
						</div>
					</DialogContent>
				</Dialog>
			</div>
		);
	}

	return (
		<>
			<MenuBar />
			<div className="text-[4.5rem] font-black flex justify-center p-4 bg-white text-slugBlue">
				<h1>{config.name}</h1>
			</div>
			{/* Warning bar */}
			{status && status.message ? (
				<div className="text-white flex w-full py-2 bg-[#E56262] justify-center">
					<div className="w-10/12 flex flex-col items-center">
						<p className="text-xl font-black">{status.message}</p>
						{status.timestamp && (
							<p className="text-sm opacity-80">
								Updated:{" "}
								{new Date(status.timestamp).toLocaleString(undefined, {
									dateStyle: "medium",
									timeStyle: "short",
								})}
							</p>
						)}
					</div>
				</div>
			) : (
				<></>
			)}
			{/* Image */}
			<div>
				<div className="w-full aspect-square relative bg-slate-300 h-[100vw] md:h-[30vw]">
					<Image
						className="w-full h-full object-cover"
						alt="picture"
						fill
						src={config.image}
					/>
				</div>
			</div>
			{/* Product Labels */}
			<div className="bg-white flex justify-center pt-5">
				<div className="w-10/12">
					<h2 className="text-slugBlue text-3xl font-bold pb-2">
						Product Inventory
					</h2>
					<p className="text-sm text-gray-600 mb-4">
						{inventoryLastUpdated ? (
							<>
								Inventory last updated:{" "}
								<time dateTime={inventoryLastUpdated}>
									{new Date(inventoryLastUpdated).toLocaleString("en-US", {
										timeZone: "America/Los_Angeles",
										month: "short",
										day: "numeric",
										year: "numeric",
										hour: "numeric",
										minute: "2-digit",
										timeZoneName: "short",
									})}
								</time>
							</>
						) : (
							"Last updated unavailable"
						)}
					</p>
					{isLoadingRequests && (
						<p role="status">Loading your saved requests…</p>
					)}
						{requestsError && (
					<p role="alert">{requestsError} Refresh the page to try again.</p>
					)}
					{foodCategories.map((category) => {
						const items = foodList.filter(
							(food) => (food.category ?? "other") === category.value
						);

						if (items.length === 0) return null;

						return (
							<section key={category.value} className="mb-6">
								<h3 className="text-slugBlue text-xl font-semibold mb-2">
									{category.label}
								</h3>

								<div className="text-slugSecondaryBlue font-semibold text-2xl grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
									{items
										.sort(
											(a, b) =>
												a.labels.join(", ").localeCompare(b.labels.join(", "), "en", {
													sensitivity: "base",
												})
										)
										.map((food) => (
											<FoodLabel
												key={food.id}
												label={food.labels.join(", ")}
												availability={food.availability ?? "in_stock"}
												foodId={food.id}
												locationId={config.dbName}
												wantsMore={requestedFoodIds.includes(food.id)}
												onWantMoreChange={handleWantMoreChange}
												requestsDisabled={isLoadingRequests || requestsError !== null}
												isHighlighted={food.id === hightlightedFoodId}
											/>
										))}
								</div>
							</section>
						);
					})}
				</div>
			</div>
			{/* Product Images */}
			<div className="bg-white flex justify-center pb-12">
				<div className="w-10/12 md:flex md:flex-row md:justify-between flex-wrap">
					{foodImages ? (
						foodImages.map((url) => <ImageCard key={url} src={url} />)
					) : (
						<></>
					)}
				</div>
			</div>
			{/* Facility Hours */}
			<div className="py-12">
				<div className="bg-white flex justify-center">
					<div className="w-10/12">
						<h2 className="text-slugBlue text-3xl font-bold pb-2">Facility Hours</h2>
					</div>
				</div>
				<div className="bg-white flex justify-center text-slugSecondaryBlue font-semibold">
					{Object.keys(config.hours).length === 0 ? (
						<p>Hours to be announced.</p>
					) : (
						<div className="w-10/12 grid grid-cols-2 gap-x-10 gap-y-2">
							<h3 className="text-2xl">Monday:</h3>
							<h3 className="text-right md:text-left text-2xl">
								{config.hours.monday}
							</h3>
							<h3 className="text-2xl">Tuesday:</h3>
							<h3 className="text-right md:text-left text-2xl">
								{config.hours.tuesday}
							</h3>
							<h3 className="text-2xl">Wednesday:</h3>
							<h3 className="text-right md:text-left text-2xl">
								{config.hours.wednesday}
							</h3>
							<h3 className="text-2xl">Thursday:</h3>
							<h3 className="text-right md:text-left text-2xl">
								{config.hours.thursday}
							</h3>
							<h3 className="text-2xl">Friday:</h3>
							<h3 className="text-right md:text-left text-2xl">
								{config.hours.friday}
							</h3>
							<h3 className="text-2xl">Saturday:</h3>
							<h3 className="text-right md:text-left text-2xl">
								{config.hours.saturday}
							</h3>
							<h3 className="text-2xl">Sunday:</h3>
							<h3 className="text-right md:text-left text-2xl">
								{config.hours.sunday}
							</h3>
						</div>
					)}
				</div>
			</div>
			{/* About */}
			<div className="bg-white flex justify-center py-12">
				<div className="w-10/12">
					<h2 className="text-slugBlue text-3xl font-bold pb-2">About</h2>
					<h3 className="text-slugSecondaryBlue font-semibold text-2xl">
						{config.about}
					</h3>
				</div>
			</div>
			{/* Footer */}
			<div className="bg-slugBlue h-32">
				<div>
					<Footer />
				</div>
			</div>
		</>
	);
}
