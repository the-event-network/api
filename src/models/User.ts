import bcrypt from "bcrypt";
import { Types } from "mongoose";
import {
  isEmail,
  isISO31661Alpha2,
  isMobilePhone,
  isURL,
  isStrongPassword,
} from "validator";
import { Schema, model, Error as MongoError } from "mongoose";
import { IUser } from "../interfaces/entities";
import HttpError from "../interfaces/HttpError";

export type StoredUser = Omit<
  IUser,
  | "_id"
  | "preferences"
  | "friends"
  | "events"
  | "createdEvents"
  | "validatePassword"
  | "save"
> & {
  _id: Types.ObjectId;
  preferences: Types.ObjectId[];
  friends: Types.ObjectId[];
  events: Types.ObjectId[];
  createdEvents: Types.ObjectId[];
};

const UserSchema = new Schema<StoredUser>({
  username: {
    type: String,
    required: [true, "Username required"],
    unique: true,
  },
  password: {
    type: String,
    required: [true, "Password required"],
    select: false,
    validate: [
      (str: string) =>
        isStrongPassword(str, {
          minLength: 8,
          minUppercase: 1,
          minLowercase: 1,
          minSymbols: 1,
          minNumbers: 1,
          returnScore: false,
        }),
      "Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, one number and one symbol",
    ],
  },
  salt: {
    type: String,
    select: false,
  },
  first_name: {
    type: String,
  },
  last_name: {
    type: String,
  },
  email: {
    type: String,
    required: [true, "Email required"],
    unique: true,
    validate: [isEmail, "Invalid email"],
  },
  birthdate: {
    type: Date,
  },
  phone: {
    type: String,
    unique: true,
    sparse: true,
    validate: [isMobilePhone, "Invalid phone number"],
  },
  profile_img: {
    type: String,
    validate: isURL,
  },
  rating: { type: Number },
  address: { type: String },
  country: {
    type: String,
    uppercase: true,
    validate: {
      validator: (value: string) => isISO31661Alpha2(value),
      message: "Invalid country code",
    },
  },
  language: {
    type: String,
    enum: { values: ["en", "es"], message: "Invalid language" },
    default: "en",
  },
  disabled: { type: Boolean, default: false },
  preferences: [{ type: Schema.Types.ObjectId, ref: "Category" }],
  new_user: { type: Boolean, default: true },
  friends: [
    {
      type: Schema.Types.ObjectId,
      ref: "User",
      timestamps: true,
      toJSON: { virtuals: true },
    },
  ],
  events: [
    {
      type: Schema.Types.ObjectId,
      ref: "Event",
      timestamps: true,
    },
  ],
  createdEvents: [
    {
      type: Schema.Types.ObjectId,
      ref: "Event",
      timestamps: true,
    },
  ],
});

UserSchema.methods.validatePassword = async function (password: string) {
  return bcrypt.compare(password, this.password);
};

UserSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  const salt = bcrypt.genSaltSync(8);
  this.salt = salt;
  this.password = await bcrypt.hash(this.password, this.salt);
});

UserSchema.post<StoredUser>(
  "save",
  function (error: Error, _doc: StoredUser, next: (err?: MongoError) => void) {
    if (error.name !== "MongoServerError") return next(error);

    const keyValue = (error as Error & { keyValue?: Record<string, unknown> })
      .keyValue;
    const field = keyValue ? Object.keys(keyValue)[0] : undefined;
    const messages: Record<string, string> = {
      email: "Email already in use",
      phone: "Phone number already in use",
      username: "Username already in use",
    };
    const message = (field && messages[field]) || "An error occurred";
    return next(new HttpError(400, message) as unknown as MongoError);
  },
);

export default model<StoredUser>("User", UserSchema);
