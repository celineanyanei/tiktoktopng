FROM node:18

# Install ffmpeg
RUN apt-get update && \
    apt-get install -y ffmpeg && \
    rm -rf /var/lib/apt/lists/*

# Create app directory
WORKDIR /usr/src/app

# Copy package.json and install dependencies
COPY package*.json ./
RUN npm install

# Copy application files
COPY . .

# Expose port (Hugging Face routes traffic to 7860 by default)
EXPOSE 7860

# Ensure directories exist and have proper permissions
RUN mkdir -p downloads outputs && chmod 777 downloads outputs

# Run the app
CMD [ "npm", "start" ]
