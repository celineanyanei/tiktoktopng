document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('convertForm');
    const submitBtn = document.getElementById('submitBtn');
    const btnText = submitBtn.querySelector('.btn-text');
    const loader = submitBtn.querySelector('.loader');
    
    const resultSection = document.getElementById('resultSection');
    const imageGrid = document.getElementById('imageGrid');
    const zipResult = document.getElementById('zipResult');
    const downloadZipBtn = document.getElementById('downloadZipBtn');

    // Handle individual image downloads via event delegation
    imageGrid.addEventListener('click', async (e) => {
        if (e.target.classList.contains('custom-dl-btn')) {
            e.preventDefault();
            const btn = e.target;
            const btnUrl = btn.getAttribute('data-url');
            const btnFilename = btn.getAttribute('data-filename');
            
            const originalText = btn.textContent;
            btn.textContent = 'Downloading...';
            btn.style.opacity = '0.7';
            btn.disabled = true;

            try {
                const res = await fetch(btnUrl);
                if (!res.ok) throw new Error('Network response was not ok');
                const blob = await res.blob();
                const blobUrl = URL.createObjectURL(blob);
                
                const tempLink = document.createElement('a');
                tempLink.style.display = 'none';
                tempLink.href = blobUrl;
                tempLink.download = btnFilename;
                document.body.appendChild(tempLink);
                tempLink.click();
                document.body.removeChild(tempLink);
                URL.revokeObjectURL(blobUrl);
            } catch (err) {
                console.error('Download error:', err);
                alert('Failed to download image.');
            } finally {
                btn.textContent = originalText;
                btn.style.opacity = '1';
                btn.disabled = false;
            }
        }
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        // Get values
        const url = document.getElementById('url').value;
        const startTime = document.getElementById('startTime').value;
        const endTime = document.getElementById('endTime').value;
        const fps = document.getElementById('fps').value;
        const zipOnly = document.getElementById('zipOnly').checked;

        // Reset UI
        resultSection.classList.add('hidden');
        imageGrid.innerHTML = '';
        zipResult.classList.add('hidden');
        
        // Set loading state
        submitBtn.disabled = true;
        btnText.textContent = 'Extracting Frames...';
        loader.classList.remove('hidden');

        try {
            const response = await fetch('/api/convert', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    url,
                    startTime,
                    endTime,
                    fps,
                    zipOnly
                })
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || 'Something went wrong during conversion.');
            }

            // Show results
            resultSection.classList.remove('hidden');

            if (data.type === 'zip') {
                zipResult.classList.remove('hidden');
                downloadZipBtn.href = data.url;
                imageGrid.classList.add('hidden');
            } else if (data.type === 'images') {
                zipResult.classList.add('hidden');
                imageGrid.classList.remove('hidden');
                
                if (data.urls && data.urls.length > 0) {
                    btnText.textContent = 'Loading images to browser...';
                    
                    const fetchPromises = data.urls.map(async (imgUrl, index) => {
                        const res = await fetch(imgUrl);
                        const blob = await res.blob();
                        const blobUrl = URL.createObjectURL(blob);
                        const filename = imgUrl.split('/').pop();
                        return { blobUrl, filename, index };
                    });
                    
                    const loadedImages = await Promise.all(fetchPromises);
                    
                    loadedImages.forEach(({blobUrl, filename, index}) => {
                        const card = document.createElement('div');
                        card.className = 'image-card';
                        
                        card.innerHTML = `
                            <img src="${blobUrl}" alt="Frame ${index + 1}" loading="lazy">
                            <div class="card-footer">
                                <button type="button" data-url="${blobUrl}" data-filename="${filename}" class="btn-download custom-dl-btn" style="border: none; cursor: pointer; font-family: inherit;">Download</button>
                            </div>
                        `;
                        
                        imageGrid.appendChild(card);
                    });
                    
                    // Auto destroy files from server since they are now in the browser RAM
                    fetch('/api/cleanup', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ sessionId: data.sessionId })
                    }).catch(console.error);
                    
                } else {
                    imageGrid.innerHTML = '<p style="grid-column: 1/-1; text-align: center;">No frames extracted. Check your time range.</p>';
                }
            }

        } catch (error) {
            alert(`Error: ${error.message}`);
        } finally {
            // Reset loading state
            submitBtn.disabled = false;
            btnText.textContent = 'Convert to PNG!';
            loader.classList.add('hidden');
        }
    });
});
