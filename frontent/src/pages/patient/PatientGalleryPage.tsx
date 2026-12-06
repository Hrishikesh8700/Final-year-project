import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Star, MapPin, CheckCircle2, Upload, ImagePlus } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { readAndCompressImageFile } from '../../utils/imageUpload';

export const PatientGalleryPage: React.FC = () => {
  const { activePatient, permanentMemories, toggleFavoriteMemory, replaceMemoryPhoto, addCapturedMemory } = useApp();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);

  const addFileInputRef = useRef<HTMLInputElement>(null);
  const replaceFileInputRef = useRef<HTMLInputElement>(null);

  const patientMemories = permanentMemories.filter((m) => m.patientId === activePatient.id);

  const categories = [
    'all',
    'Family & Social',
    'Outdoor & Nature',
    'Wellness & Rest',
    'Meals & Dining',
    'Live Snapshot',
  ];

  const handleAddNewPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readAndCompressImageFile(file);
      const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      addCapturedMemory({
        imageUrl: dataUrl,
        title: baseName || 'Personal Memory Photo',
        summary: `Uploaded personal memory photo by ${activePatient.name}.`,
        location: activePatient.homeLocation,
      });
    } catch (err) {
      console.error('Could not upload photo:', err);
    } finally {
      e.target.value = '';
    }
  };

  const handleReplacePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !replaceTargetId) return;
    try {
      const dataUrl = await readAndCompressImageFile(file);
      replaceMemoryPhoto(replaceTargetId, dataUrl);
    } catch (err) {
      console.error('Could not replace memory photo:', err);
    } finally {
      setReplaceTargetId(null);
      e.target.value = '';
    }
  };

  const filteredMemories = patientMemories.filter((mem) => {
    const matchesCategory = selectedCategory === 'all' || mem.category === selectedCategory;
    const matchesFavorites = !onlyFavorites || mem.isFavorite;
    const matchesSearch =
      mem.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      mem.summary.toLowerCase().includes(searchQuery.toLowerCase()) ||
      mem.location.toLowerCase().includes(searchQuery.toLowerCase());

    return matchesCategory && matchesFavorites && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Hidden file inputs for adding or replacing photos */}
      <input
        ref={addFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleAddNewPhoto}
        className="hidden"
      />
      <input
        ref={replaceFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleReplacePhoto}
        className="hidden"
      />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#25264A]">Photo Memory Gallery</h1>
          <p className="text-xs text-[#77778A] mt-0.5">
            Browse your memories or upload your own photos to replace any sample image.
          </p>
        </div>

        <button
          type="button"
          onClick={() => addFileInputRef.current?.click()}
          className="px-4 py-2.5 min-h-[44px] bg-[#3538CD] hover:bg-[#292B9E] text-white text-xs font-bold rounded-2xl transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0 shadow-xs"
        >
          <ImagePlus className="w-4 h-4" />
          <span>Upload My Photo</span>
        </button>
      </div>

      {/* Search & Filters */}
      <div className="bg-white rounded-3xl border border-[#EEEAFE] p-4 shadow-xs space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#77778A] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by keywords, place, or person..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-[#FFF8EE] border border-[#EEEAFE] rounded-2xl text-xs text-[#25264A] placeholder-[#77778A] focus:outline-hidden focus:border-[#3538CD]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((cat) => (
              <button
                type="button"
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-[#3538CD] text-white shadow-xs'
                    : 'bg-[#FFF8EE] text-[#77778A] hover:text-[#25264A] border border-[#EEEAFE]'
                }`}
              >
                {cat === 'all' ? 'All Photos' : cat}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOnlyFavorites(!onlyFavorites)}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              onlyFavorites
                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                : 'bg-[#FFF8EE] text-[#77778A] hover:text-[#25264A] border border-[#EEEAFE]'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-amber-400 text-amber-600' : ''}`} />
            <span>Favorites ({patientMemories.filter((m) => m.isFavorite).length})</span>
          </button>
        </div>
      </div>

      {/* Gallery Grid */}
      {filteredMemories.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredMemories.map((mem) => (
            <div
              key={mem.id}
              onClick={() => navigate(`/patient/memory/${mem.id}`)}
              className="bg-white rounded-3xl border border-[#EEEAFE] overflow-hidden shadow-xs hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
            >
              <div>
                <div className="relative h-48 w-full bg-[#EEEAFE] overflow-hidden">
                  <img
                    src={mem.imageUrl}
                    alt={mem.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-104 transition-transform duration-500"
                  />
                  <div className="absolute top-3 left-3 bg-white/90 backdrop-blur-xs px-2.5 py-1 rounded-xl text-[10px] font-bold text-[#25264A]">
                    {mem.formattedDate}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavoriteMemory(mem.id);
                    }}
                    className="absolute top-3 right-3 p-1.5 rounded-xl bg-white/90 backdrop-blur-xs text-[#77778A] hover:text-amber-500 transition-colors shadow-xs cursor-pointer"
                    aria-label="Toggle favorite"
                  >
                    <Star className={`w-4 h-4 ${mem.isFavorite ? 'fill-amber-400 text-amber-500' : ''}`} />
                  </button>
                </div>

                <div className="p-4">
                  <h3 className="text-sm font-bold text-[#25264A] group-hover:text-[#3538CD] transition-colors">
                    {mem.title}
                  </h3>
                  <p className="text-[11px] text-[#77778A] flex items-center gap-1 mt-1">
                    <MapPin className="w-3 h-3 text-[#3538CD]" />
                    {mem.location}
                  </p>
                  <p className="text-xs text-[#25264A] mt-2 line-clamp-2 leading-relaxed bg-[#FFF8EE] p-2.5 rounded-xl border border-[#EEEAFE]">
                    {mem.summary}
                  </p>
                </div>
              </div>

              <div className="p-4 pt-2 border-t border-[#EEEAFE] flex items-center justify-between gap-2 text-xs font-semibold text-[#3538CD]">
                <span>Open Memory</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setReplaceTargetId(mem.id);
                    replaceFileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFF8EE] hover:bg-[#EEEAFE] text-[#25264A] hover:text-[#3538CD] border border-[#EEEAFE] text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Replace Photo</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-3xl p-12 text-center border border-[#EEEAFE]">
          <CheckCircle2 className="w-10 h-10 text-[#3538CD] mx-auto mb-2 opacity-60" />
          <h3 className="text-sm font-bold text-[#25264A]">No matching photos found</h3>
          <p className="text-xs text-[#77778A] mt-1 max-w-sm mx-auto">
            Try clearing your search query or toggling the category filters.
          </p>
        </div>
      )}
    </div>
  );
};
