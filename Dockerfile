FROM node:18

# Install ffmpeg
RUN apt-get update && \
    apt-get install -y ffmpeg && \
    rm -rf /var/lib/apt/lists/*

# The "node" image already includes a user named "node" with UID 1000
# Switch to the "node" user
USER node

# Set home to the node user's home directory
ENV HOME=/home/node \
    PATH=/home/node/.local/bin:$PATH

# Set the working directory
WORKDIR $HOME/app

# Copy the package files setting the owner to node
COPY --chown=node package*.json ./
RUN npm install

# Copy application files
COPY --chown=node . .

# Expose port 7860
EXPOSE 7860

# Run the app
CMD [ "npm", "start" ]
