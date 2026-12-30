import data from "../seeder/data.json";
import * as categoryRepository from "../repositories/category.repository";
import * as eventRepository from "../repositories/event.repository";
import * as userRepository from "../repositories/user.repository";
import * as commentRepository from "../repositories/comment.repository";
import * as ratingRepository from "../repositories/rating.repository";
import { printLine } from "../utils/cli";

interface SeedUser {
  username: string;
  password: string;
  email: string;
  first_name: string;
  last_name: string;
  birthdate: string;
  address?: string;
  country?: string;
  language?: string;
  preferences?: string[];
}

interface SeedEvent {
  title: string;
  description: string;
  location: string;
  start_date: string;
  end_date: string;
  img: string;
  category: string;
  createdBy: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  city?: string;
}

export async function generateData() {
  for (let i = 0; i < data.categories.length; i++) {
    await categoryRepository.createOne({ name: data.categories[i] });
  }

  const users = data.users as SeedUser[];
  for (let i = 0; i < users.length; i++) {
    const userData = users[i];
    const newUser = await userRepository.createOne({
      username: userData.username,
      password: userData.password,
      email: userData.email,
      first_name: userData.first_name,
      last_name: userData.last_name,
      birthdate: new Date(userData.birthdate),
      address: userData.address,
      country: userData.country,
      language: userData.language === "en" ? "en" : "es",
    });
    printLine(`User ${newUser.username} created`);

    if (userData.preferences?.length) {
      const categories = await Promise.all(
        userData.preferences.map((name) => categoryRepository.findOne(name)),
      );
      const categoryIds = categories
        .filter((category) => category !== null)
        .map((category) => category!._id.toString());
      await userRepository.addPreferences(newUser._id, categoryIds);
      printLine(`Preferences set for ${newUser.username}`);
    }
  }

  const events = data.events as SeedEvent[];
  for (let i = 0; i < events.length; i++) {
    const eventData = events[i];
    const category = await categoryRepository.findOne(eventData.category);
    if (!category) throw new Error("Category not found");

    const createdBy = await userRepository.findOne({
      username: eventData.createdBy,
    });
    if (!createdBy) throw new Error("User not found");

    const event = await eventRepository.createOne({
      title: eventData.title,
      description: eventData.description,
      location: eventData.location,
      country: eventData.country ?? "MX",
      latitude: eventData.latitude ?? 19.0414,
      longitude: eventData.longitude ?? -98.2063,
      city: eventData.city,
      start_date: new Date(eventData.start_date),
      end_date: new Date(eventData.end_date),
      img: eventData.img,
      category,
      private: false,
      createdBy,
    });
    await userRepository.addCreatedEvent(createdBy._id, event._id);
    printLine(`Event ${event.title} created`);
  }

  for (let i = 0; i < data.roles.length; i++) {
    const user = await userRepository.findOne({ username: data.roles[i].user });
    if (!user) throw new Error("User not found");
    const event = await eventRepository.findOne({ title: data.roles[i].event });
    if (!event) throw new Error("Event not found");
    await eventRepository.addUser(user._id, event._id);
    await userRepository.addEvent(user._id, event._id);
  }

  for (let i = 0; i < data.comments.length; i++) {
    const user = await userRepository.findOne({
      username: data.comments[i].user,
    });
    if (!user) throw new Error("User not found");
    const event = await eventRepository.findOne({
      title: data.comments[i].event,
    });
    if (!event) throw new Error("Event not found");
    const comment = await commentRepository.createOne({
      user,
      event,
      text: data.comments[i].text,
    });
    await eventRepository.updateOneById(event._id, {
      comments: [...event.comments, comment],
    });
  }

  for (let i = 0; i < data.ratings.length; i++) {
    const ratedBy = await userRepository.findOne({
      username: data.ratings[i].ratedBy,
    });
    if (!ratedBy) throw new Error("User not found");
    const event = await eventRepository.findOne({
      title: data.ratings[i].event,
    });
    if (!event) throw new Error("Event not found");
    const rating = await ratingRepository.createOne({
      ratedBy,
      event,
      ratedUser: event.createdBy,
      rating: data.ratings[i].rating,
    });
    if (rating._id) await eventRepository.addRating(event._id, rating._id);
  }

  printLine("Fake data created");
}
