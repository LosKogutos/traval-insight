
type CountryApi = {
  country: string;
  tier1: {
    safety_and_security?: {
      petty_theft_rate?: number;
      violent_crime_rate?: number;
      safety_perception_score?: number;
      summary?: string;
    };
    road_safety?: {
      accidents_per_100k?: number;
      driving_conditions_score?: number;
      summary?: string;
    };
    weather_and_climate?: {
      temperature_celsius_avg?: Record<string, number>;
      rainfall_mm_avg?: Record<string, number>;
      daylight_hours_avg?: Record<string, number>;
      best_months_to_visit?: string[];
    };
    costs_and_budgeting?: {
      accommodation_eur?: { budget_hostel_range?: [number, number]; mid_range_hotel_range?: [number, number]; };
      meals_eur?: { cheap_local_meal_range?: [number, number]; mid_range_restaurant_for_two_range?: [number, number]; };
      public_transport_eur?: { urban_ticket?: number; intercity_ticket_range?: [number, number]; };
      taxi_uber_15min_range_eur?: [number, number];
    };
    travel_practicalities?: {
      visa_requirements?: string;
      languages?: { main_language?: string; english_proficiency_index?: number; };
    };
  };
  tier2?: {
    costs_and_budgeting?: { attractions_museum_entry_avg_eur?: number };
    travel_practicalities?: {
      internet_sim?: { availability?: string; average_cost_range_eur?: [number, number]; data_allowance_gb?: number; };
      currency_info?: { currency?: string; exchange_rate_to_eur?: number; card_acceptance_score?: number; };
    };
    infrastructure_and_mobility?: { public_transport_coverage_score?: number; summary?: string; };
    traveler_experience?: { hospitality_score?: number; solo_travel_safety_score?: number; lgbtq_safety_score?: number; key_activity_categories?: string[]; };
    indices_and_benchmarks?: {
      human_development_index?: number; global_peace_index_rank?: number; cost_of_living_index?: number;
      climate_risk_index?: number; tourism_competitiveness_index_rank?: number;
    };
  };
};
