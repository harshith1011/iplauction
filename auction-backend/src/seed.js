import { query } from './db.js';
import { AUCTION_PLAYERS, canonicalPlayerName } from './auctionSets.js';
import dotenv from 'dotenv';
dotenv.config();

/*==============================================================================
SEED: IPL Mega Auction 2027 player pool
Sources: (1) Current core squads retained & traded-in for 2027 (Nov 2026 window)
         (2) Marquee / released stars released into Set-1 Auction Pool
==============================================================================*/

const FRANCHISE_BY_CODE = {
  CSK: 'Chennai Super Kings', MI: 'Mumbai Indians',
  RCB: 'Royal Challengers Bengaluru', KKR: 'Kolkata Knight Riders',
  SRH: 'Sunrisers Hyderabad', RR: 'Rajasthan Royals',
  DC: 'Delhi Capitals', LSG: 'Lucknow Super Giants',
  PBKS: 'Punjab Kings', GT: 'Gujarat Titans',
};

function P({ name, franchiseCode, origin = 'Indian', playerType = 'capped',
             category = 'Batter', basePriceLakh = 50, isMarquee = false,
             auctionSet = 1, auctionOrder = 0, bcci = false, lastIntlXI = null,
             overseas = false }) {
  return {
    name, franchiseCode, origin, playerType, category, basePriceLakh,
    isMarquee, auctionSet, auctionOrder, bcciCentralContract: bcci,
    lastIntlXiYear: lastIntlXI, status: 'unsold',
  };
}

const CORE_SQUADS = {};

CORE_SQUADS.CSK = [
  { name: 'Ruturaj Gaikwad', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 150, bcci: true, lastIntlXI: 2024 },
  { name: 'Sanju Samson', origin: 'Indian', playerType: 'capped', category: 'Wicketkeeper', basePriceLakh: 150, bcci: true, lastIntlXI: 2024 },
  { name: 'Shivam Dube', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 150, bcci: true, lastIntlXI: 2024 },
  { name: 'Ayush Mhatre', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Dewald Brevis', origin: 'Overseas', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30, overseas: true },
  { name: 'Urvil Patel', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Sarfaraz Khan', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Kartik Sharma', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Liam Livingstone', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true, traded: true },
  { name: 'Jamie Overton', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 50, overseas: true, traded: true },
  { name: 'Jack Edwards', origin: 'Overseas', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30, overseas: true, traded: true },
  { name: 'Noor Ahmad', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 100, overseas: true },
  { name: 'Akeal Hosein', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 50, overseas: true },
  { name: 'Rahul Chahar', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 50 },
  { name: 'Shreyas Gopal', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Anshul Kamboj', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Mukesh Choudhary', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Gurjapneet Singh', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Ramakrishna Ghosh', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
];
CORE_SQUADS.MI = [
  { name: 'Rohit Sharma', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 200, bcci: true, lastIntlXI: 2024 },
  { name: 'Suryakumar Yadav', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 200, bcci: true, lastIntlXI: 2024 },
  { name: 'Tilak Varma', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 150, bcci: true, lastIntlXI: 2024 },
  { name: 'Jasprit Bumrah', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 200, bcci: true, lastIntlXI: 2024 },
  { name: 'Arshdeep Singh', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 200, bcci: true, lastIntlXI: 2024, traded: true },
  { name: 'Quinton de Kock', origin: 'Overseas', playerType: 'capped', category: 'Wicketkeeper', basePriceLakh: 150, overseas: true },
  { name: 'Ryan Rickelton', origin: 'Overseas', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30, overseas: true },
  { name: 'Will Jacks', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true },
  { name: 'Mitchell Santner', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true },
  { name: 'Sherfane Rutherford', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 50, overseas: true },
  { name: 'Corbin Bosch', origin: 'Overseas', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30, overseas: true },
  { name: 'Naman Dhir', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 50 },
  { name: 'Shardul Thakur', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 50 },
  { name: 'Raj Angad Bawa', origin: 'Indian', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30 },
  { name: 'Ashwani Kumar', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Raghu Sharma', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
];

CORE_SQUADS.RCB = [
  { name: 'Virat Kohli', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 200, bcci: true, lastIntlXI: 2024 },
  { name: 'Rajat Patidar', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 150, bcci: true, lastIntlXI: 2024 },
  { name: 'Phil Salt', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 100, overseas: true },
  { name: 'Josh Hazlewood', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 150, overseas: true },
  { name: 'Bhuvneshwar Kumar', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 100, bcci: true, lastIntlXI: 2023 },
  { name: 'Venkatesh Iyer', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100 },
  { name: 'Devdutt Padikkal', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 50 },
  { name: 'Jitesh Sharma', origin: 'Indian', playerType: 'capped', category: 'Wicketkeeper', basePriceLakh: 50 },
  { name: 'Tim David', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 50, overseas: true },
  { name: 'Krunal Pandya', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 50 },
  { name: 'Romario Shepherd', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 50, overseas: true },
  { name: 'Nuwan Thushara', origin: 'Overseas', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30, overseas: true },
  { name: 'Jacob Duffy', origin: 'Overseas', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30, overseas: true },
  { name: 'Jordan Cox', origin: 'Overseas', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30, overseas: true },
  { name: 'Yash Dayal', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 50 },
  { name: 'Suyash Sharma', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Rasikh Dar', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Abhinandan Singh', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Vicky Ostwal', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Kanishk Chouhan', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
];

CORE_SQUADS.KKR = [
  { name: 'Cameron Green', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 150, overseas: true },
  { name: 'Sunil Narine', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true },
  { name: 'Rinku Singh', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 100 },
  { name: 'Varun Chakaravarthy', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 100 },
  { name: 'Harshit Rana', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 100 },
  { name: 'Finn Allen', origin: 'Overseas', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30, overseas: true },
  { name: 'Rovman Powell', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 50, overseas: true },
  { name: 'Tim Seifert', origin: 'Overseas', playerType: 'uncapped', category: 'Wicketkeeper', basePriceLakh: 30, overseas: true },
  { name: 'Angkrish Raghuvanshi', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Ramandeep Singh', origin: 'Indian', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30 },
  { name: 'Manish Pandey', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 50 },
  { name: 'Vaibhav Arora', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Anukul Roy', origin: 'Indian', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30 },
  { name: 'Kartik Tyagi', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Prashant Solanki', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Sarthak Ranjan', origin: 'Indian', playerType: 'uncapped', category: 'Wicketkeeper', basePriceLakh: 30 },
  { name: 'Saurabh Dubey', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
];

CORE_SQUADS.SRH = [
  { name: 'Pat Cummins', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 200, overseas: true },
  { name: 'Abhishek Sharma', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100 },
  { name: 'Heinrich Klaasen', origin: 'Overseas', playerType: 'capped', category: 'Wicketkeeper', basePriceLakh: 150, overseas: true },
  { name: 'Ishan Kishan', origin: 'Indian', playerType: 'capped', category: 'Wicketkeeper', basePriceLakh: 150 },
  { name: 'Nitish Kumar Reddy', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100 },
  { name: 'T Natarajan', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 100, traded: true },
  { name: 'Khaleel Ahmed', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 50, traded: true },
  { name: 'Nathan Ellis', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 50, overseas: true, traded: true },
  { name: 'Brydon Carse', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 50, overseas: true },
  { name: 'Eshan Malinga', origin: 'Overseas', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30, overseas: true },
  { name: 'Aniket Verma', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Harsh Dubey', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Smaran Ravichandran', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Salil Arora', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Praful Hinge', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Sakib Hussain', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Shivang Kumar', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Krans Fuletra', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
];

CORE_SQUADS.RR = [
  { name: 'Riyan Parag', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100 },
  { name: 'Yashasvi Jaiswal', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 150, bcci: true, lastIntlXI: 2024 },
  { name: 'Ravindra Jadeja', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 200, bcci: true, lastIntlXI: 2024 },
  { name: 'Dhruv Jurel', origin: 'Indian', playerType: 'uncapped', category: 'Wicketkeeper', basePriceLakh: 30 },
  { name: 'Jofra Archer', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 200, overseas: true },
  { name: 'Mohammed Shami', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 200, bcci: true, lastIntlXI: 2023, traded: true },
  { name: 'Ravi Bishnoi', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 100 },
  { name: 'Vaibhav Sooryavanshi', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Sandeep Sharma', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 50 },
  { name: 'Nandre Burger', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 50, overseas: true },
  { name: 'Donovan Ferreira', origin: 'Overseas', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30, overseas: true },
  { name: 'Lhuan-dre Pretorius', origin: 'Overseas', playerType: 'uncapped', category: 'Wicketkeeper', basePriceLakh: 30, overseas: true },
  { name: 'Dasun Shanaka', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 50, overseas: true },
  { name: 'M Siddharth', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30, traded: true },
  { name: 'Shubham Dubey', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Sushant Mishra', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Aman Rao Perala', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Brijesh Sharma', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Yash Punja', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
];

CORE_SQUADS.DC = [
  { name: 'Rishabh Pant', origin: 'Indian', playerType: 'capped', category: 'Wicketkeeper', basePriceLakh: 200, traded: true },
  { name: 'KL Rahul', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 200 },
  { name: 'Axar Patel', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 150 },
  { name: 'Tristan Stubbs', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 100, overseas: true },
  { name: 'David Miller', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 100, overseas: true },
  { name: 'Lungi Ngidi', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 50, overseas: true },
  { name: 'Kyle Jamieson', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true },
  { name: 'Mukesh Kumar', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 50 },
  { name: 'Prithvi Shaw', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 50 },
  { name: 'Ashutosh Sharma', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Sameer Rizvi', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Vipraj Nigam', origin: 'Indian', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30 },
  { name: 'Zeeshan Ansari', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30, traded: true },
  { name: 'Auqib Nabi', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Madhav Tiwari', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Tripurana Vijay', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
];

CORE_SQUADS.LSG = [
  { name: 'Nicholas Pooran', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 150, overseas: true },
  { name: 'Mitchell Marsh', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 150, overseas: true },
  { name: 'Aiden Markram', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 100, overseas: true },
  { name: 'Kuldeep Yadav', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 150, traded: true },
  { name: 'Sam Curran', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true, traded: true },
  { name: 'Mayank Yadav', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Mohsin Khan', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Josh Inglis', origin: 'Overseas', playerType: 'uncapped', category: 'Wicketkeeper', basePriceLakh: 30, overseas: true },
  { name: 'Ayush Badoni', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Abdul Samad', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Shahbaz Ahmed', origin: 'Indian', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30 },
  { name: 'Digvesh Rathi', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Prince Yadav', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Akash Singh', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Arjun Tendulkar', origin: 'Indian', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30 },
  { name: 'Himmat Singh', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Mukul Choudhary', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Akshat Raghuvanshi', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
];

CORE_SQUADS.PBKS = [
  { name: 'Shreyas Iyer', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 150 },
  { name: 'Hardik Pandya', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 200, traded: true },
  { name: 'Yuzvendra Chahal', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 100 },
  { name: 'Marcus Stoinis', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true },
  { name: 'Marco Jansen', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true },
  { name: 'Azmatullah Omarzai', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 50, overseas: true },
  { name: 'Prabhsimran Singh', origin: 'Indian', playerType: 'uncapped', category: 'Wicketkeeper', basePriceLakh: 30 },
  { name: 'Shashank Singh', origin: 'Indian', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30 },
  { name: 'Priyansh Arya', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Cooper Connolly', origin: 'Overseas', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30, overseas: true },
  { name: 'Xavier Bartlett', origin: 'Overseas', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30, overseas: true },
  { name: 'Ben Dwarshuis', origin: 'Overseas', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30, overseas: true },
  { name: 'Harpreet Brar', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Yash Thakur', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Vyshak Vijaykumar', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Musheer Khan', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Vishnu Vinod', origin: 'Indian', playerType: 'uncapped', category: 'Wicketkeeper', basePriceLakh: 30 },
  { name: 'Suryansh Shedge', origin: 'Indian', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30 },
  { name: 'Harnoor Singh', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
];

CORE_SQUADS.GT = [
  { name: 'Shubman Gill', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 200, bcci: true, lastIntlXI: 2024 },
  { name: 'Rashid Khan', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 150, overseas: true },
  { name: 'Jos Buttler', origin: 'Overseas', playerType: 'capped', category: 'Wicketkeeper', basePriceLakh: 200, overseas: true },
  { name: 'Sai Sudharsan', origin: 'Indian', playerType: 'capped', category: 'Batter', basePriceLakh: 100 },
  { name: 'Kagiso Rabada', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 150, overseas: true },
  { name: 'Mohammed Siraj', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 100 },
  { name: 'Prasidh Krishna', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 100 },
  { name: 'Washington Sundar', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 50 },
  { name: 'Harshal Patel', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 50, traded: true },
  { name: 'Rahul Tewatia', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 50 },
  { name: 'Glenn Phillips', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 100, overseas: true },
  { name: 'Jason Holder', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true },
  { name: 'Tom Banton', origin: 'Overseas', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30, overseas: true },
  { name: 'R Sai Kishore', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 50 },
  { name: 'Shahrukh Khan', origin: 'Indian', playerType: 'uncapped', category: 'Batter', basePriceLakh: 30 },
  { name: 'Manav Suthar', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Nishant Sindhu', origin: 'Indian', playerType: 'uncapped', category: 'All-rounder', basePriceLakh: 30 },
  { name: 'Gurnoor Brar', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
  { name: 'Jayant Yadav', origin: 'Indian', playerType: 'capped', category: 'All-rounder', basePriceLakh: 50 },
  { name: 'Anuj Rawat', origin: 'Indian', playerType: 'uncapped', category: 'Wicketkeeper', basePriceLakh: 30 },
  { name: 'Ashok Sharma', origin: 'Indian', playerType: 'uncapped', category: 'Bowler', basePriceLakh: 30 },
];

const MARQUEE_POOL = [
  { name: 'Travis Head', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 200, overseas: true },
  { name: 'Mitchell Starc', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 200, overseas: true },
  { name: 'Trent Boult', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 150, overseas: true },
  { name: 'Matheesha Pathirana', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 100, overseas: true },
  { name: 'Shimron Hetmyer', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 100, overseas: true },
  { name: 'Avesh Khan', origin: 'Indian', playerType: 'capped', category: 'Bowler', basePriceLakh: 50 },
  { name: 'Faf du Plessis', origin: 'Overseas', playerType: 'capped', category: 'Batter', basePriceLakh: 150, overseas: true },
  { name: 'Glenn Maxwell', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 150, overseas: true },
  { name: 'Wanindu Hasaranga', origin: 'Overseas', playerType: 'capped', category: 'All-rounder', basePriceLakh: 100, overseas: true },
  { name: 'Lockie Ferguson', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 100, overseas: true },
  { name: 'Reece Topley', origin: 'Overseas', playerType: 'capped', category: 'Bowler', basePriceLakh: 50, overseas: true },
];

function buildPlayers() {
  const legacyPlayers = [];
  let order = 0;
  const marqueeBatters = MARQUEE_POOL.filter(p => p.category === 'Batter').sort((a, b) => b.basePriceLakh - a.basePriceLakh);
  const marqueeOthers = MARQUEE_POOL.filter(p => p.category !== 'Batter').sort((a, b) => b.basePriceLakh - a.basePriceLakh);
  [...marqueeBatters, ...marqueeOthers].forEach(p => {
    legacyPlayers.push({ ...p, franchiseCode: null, auctionSet: 1, auctionOrder: order++, isMarquee: true });
  });
  const franchiseOrder = ['CSK', 'MI', 'RCB', 'KKR', 'SRH', 'RR', 'DC', 'LSG', 'PBKS', 'GT'];
  franchiseOrder.forEach(code => {
    const squad = CORE_SQUADS[code] || [];
    const batters = squad.filter(p => p.category === 'Batter');
    const others = squad.filter(p => p.category !== 'Batter');
    [...batters, ...others].forEach(p => {
      legacyPlayers.push({ ...p, franchiseCode: code, auctionSet: 1, auctionOrder: order++, isMarquee: false });
    });
  });
  const legacyByName = new Map(legacyPlayers.map(player => [canonicalPlayerName(player.name), player]));
  return AUCTION_PLAYERS.map(player => {
    const legacy = legacyByName.get(player.name);
    return {
      ...player,
      basePriceLakh: legacy?.basePriceLakh ?? 30,
      bcciCentralContract: legacy?.bcciCentralContract ?? false,
      lastIntlXiYear: legacy?.lastIntlXiYear ?? null,
      status: 'unsold',
    };
  });
}

const PLAYERS = buildPlayers();

async function run() {
  console.log(`Seeding ${PLAYERS.length} players ...`);
  await query(`TRUNCATE TABLE auction_rooms RESTART IDENTITY CASCADE`);
  const defaultRoomId = '00000000-0000-4000-8000-000000000001';
  await query(`INSERT INTO auction_rooms (id) VALUES ($1)`, [defaultRoomId]);
  for (const [code, name] of Object.entries(FRANCHISE_BY_CODE)) {
    await query(
      `INSERT INTO franchises (room_id, name, short_code, purse_remaining_cr, purse_start_cr)
       VALUES ($1, $2, $3, $4, $4) ON CONFLICT (room_id, short_code) DO UPDATE
         SET purse_remaining_cr = EXCLUDED.purse_remaining_cr`,
      [defaultRoomId, name, code, 120.00]
    );
  }
  for (const p of PLAYERS) {
    const fc = p.franchiseCode ? (await query(`SELECT id FROM franchises WHERE room_id=$1 AND short_code=$2`, [defaultRoomId, p.franchiseCode])).rows[0] : null;
    const prevFranchiseId = fc ? fc.id : null;
    await query(
      `INSERT INTO players
         (room_id, name, short_name, player_type, origin, category, base_price_lakh,
          is_marquee, auction_set, auction_order, bcci_central_contract,
          last_intl_xi_year, status, previous_franchise_id, current_ipl_price_cr)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'unsold',$13,$14)`,
      [
        defaultRoomId, p.name, p.name.split(' ').pop(),
        p.playerType, p.origin, p.category, p.basePriceLakh,
        p.isMarquee, p.auctionSet, p.auctionOrder, p.bcciCentralContract,
        p.lastIntlXiYear, prevFranchiseId,
        p.currentIplPriceCr
      ]
    );
  }
  await query(
    `INSERT INTO auction_state (room_id, status, current_set, current_order)
     VALUES ($1, 'idle', 1, 0)
     ON CONFLICT (room_id) DO UPDATE SET status='idle', current_set=1, current_order=0,
       auto_advance=FALSE, bid_timer_seconds=15, current_player_id=NULL, current_bid_cr=0, current_bidder_id=NULL`
    , [defaultRoomId]
  );
  console.log(`Done. Seeded ${PLAYERS.length} players across 10 franchises.`);
  process.exit(0);
}

run().catch(err => { console.error(err); process.exit(1); });
