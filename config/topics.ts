/**
 * Topic pools for item generation (plan §4.1: rotate topics to avoid repeats).
 * The pipeline picks the least-used topic for a task type, then a random one
 * among ties. Neutral, non-sensitive subjects only.
 */
export const ACADEMIC_TOPICS = [
  "animal migration and navigation",
  "coral reef ecosystems",
  "plate tectonics and earthquakes",
  "the formation of deserts",
  "glaciers and climate records",
  "photosynthesis and plant adaptation",
  "pollination and insect decline",
  "the water cycle in cities",
  "soil erosion and agriculture",
  "the history of writing systems",
  "early printing and the spread of literacy",
  "ancient trade routes",
  "the archaeology of early farming",
  "the development of the calendar",
  "how memory works",
  "sleep and learning",
  "child language acquisition",
  "bilingualism and the brain",
  "decision-making and cognitive biases",
  "group behaviour and conformity",
  "supply and demand in markets",
  "the economics of public goods",
  "urban planning and public transport",
  "the history of money",
  "renewable energy storage",
  "the physics of sound",
  "how telescopes changed astronomy",
  "the life cycle of stars",
  "exoplanets and habitability",
  "antibiotic resistance",
  "vaccination and immunity (general principles)",
  "nutrition and metabolism",
  "the invention of photography",
  "architecture and climate",
  "the origins of jazz",
  "art restoration techniques",
  "theatre in ancient Greece",
  "the history of maps",
  "coastal erosion",
  "volcanoes and fertile land",
  "bird song and communication",
  "the domestication of animals",
  "fungi and forest networks",
  "the chemistry of cooking",
  "materials science and plastics",
  "the industrial revolution and work",
  "museums and cultural heritage",
  "linguistic change over time",
] as const;

export const DAILY_LIFE_TOPICS = [
  "library services and study rooms",
  "student housing and maintenance requests",
  "campus dining and meal plans",
  "student clubs and societies",
  "sports facilities and fitness classes",
  "campus shuttle and transportation",
  "the student health centre",
  "career fair and internships",
  "course registration and deadlines",
  "IT help desk and campus Wi-Fi",
  "volunteering opportunities",
  "part-time jobs on campus",
  "campus events and concerts",
  "lost and found",
  "bike rental and parking",
  "the campus bookstore",
  "orientation week",
  "a community farmers' market",
  "apartment rental and roommates",
  "a local museum visit",
  "a weekend hiking trip",
  "a laboratory safety briefing",
  "a study-abroad information session",
  "a coffee shop loyalty programme",
] as const;

/** Take an Interview: everyday-to-abstract themes people can talk about from experience. */
export const INTERVIEW_TOPICS = [
  "technology in everyday life",
  "learning habits and study methods",
  "travel and new places",
  "food and cooking",
  "work, careers and ambitions",
  "friendship and staying in touch",
  "city life versus the countryside",
  "sports and staying active",
  "music and entertainment",
  "everyday environmental habits",
  "online shopping",
  "public transport and commuting",
  "volunteering and helping others",
  "reading habits",
  "social media and communication",
  "time management and stress",
  "working from home",
  "museums and culture",
  "learning a foreign language",
  "hobbies and free time",
] as const;

import type { TaskType } from "./exam";

export function topicPool(taskType: TaskType): readonly string[] {
  switch (taskType) {
    case "read_daily_life":
    case "write_email":
    case "build_a_sentence":
    case "listen_choose_response":
    case "listen_conversation":
    case "listen_announcement":
    case "listen_and_repeat":
      return DAILY_LIFE_TOPICS;
    case "take_an_interview":
      return INTERVIEW_TOPICS;
    default:
      return ACADEMIC_TOPICS;
  }
}
